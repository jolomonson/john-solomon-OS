/**
 * Importer for John's "Signal vs Noise (2026)" Google Sheet, downloaded as CSV
 * (File → Download → Comma-separated values, with the Signal/Noise tab open).
 *
 * Layout: Date | Days | Signal | Status | Noise | Status | Companies | (backlog list)
 * - A date cell is merged across that day's rows, so in CSV it appears on the
 *   first row only: later rows inherit the date above.
 * - Each row can hold one signal task, one noise task and one backlog item.
 * - "Companies" is a reference list, not per-row data, so it is ignored.
 *
 * Pure functions only: the same parser runs in the browser (preview) and on
 * the server (the actual import).
 */
import { defaultTaskKind, type TaskKind } from "@/lib/rules";
import type { Attention } from "@/lib/schemas/portfolio";
import type { ISODate } from "@/lib/dates";

// ---------------------------------------------------------------------------
// CSV (RFC 4180: quoted fields, doubled quotes, newlines inside quotes)
// ---------------------------------------------------------------------------
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Cell interpretation
// ---------------------------------------------------------------------------
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "November 16, 2026" · "16 November 2026" · "Nov 16, 2026" · "2026-11-16" · "16/11/2026" → ISO date. */
export function parseSheetDate(raw: string): ISODate | null {
  const s = raw.trim().replace(/^[A-Za-z]+day,?\s+/, ""); // drop a leading weekday
  if (!s) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
  };
  const month = (name: string) => MONTHS.findIndex((m) => m.startsWith(name.toLowerCase().slice(0, 3))) + 1;

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (m && month(m[1])) return valid(+m[3], month(m[1]), +m[2]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (m && month(m[2])) return valid(+m[3], month(m[2]), +m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // day/month/year (Lagos)
  if (m) return valid(+m[3], +m[2], +m[1]);
  return null;
}

/** The sheet's statuses (typos included) → task_status option values. */
export function mapSheetStatus(raw: string): { status: string; known: boolean } {
  const s = raw.trim().toLowerCase().replace(/[.!]+$/, "");
  if (!s) return { status: "todo", known: true };
  if (["done", "dnoe", "doen", "don", "complete", "completed", "finished", "✓", "✔", "yes", "y"].includes(s)) return { status: "done", known: true };
  if (["started", "start", "in progress", "in-progress", "ongoing", "wip"].includes(s)) return { status: "in_progress", known: true };
  if (["partial", "partially", "partly", "half"].includes(s)) return { status: "partial", known: true };
  if (["blocked", "stuck", "waiting"].includes(s)) return { status: "blocked", known: true };
  if (["carried", "moved", "rolled over"].includes(s)) return { status: "carried", known: true };
  if (["todo", "to do", "not started", "pending"].includes(s)) return { status: "todo", known: true };
  return { status: "todo", known: false };
}

/** URLs and bare domains mentioned in a cell, e.g. "politicalbaby.ignitiohub.com". */
export function extractLinks(text: string): string[] {
  const found = text.match(/\bhttps?:\/\/[^\s<>"')]+|\b(?:[a-z0-9-]+\.)+(?:com|io|app|ai|org|net|tech|africa|ca|co|uk|edu|dev|ng)(?:\/[^\s<>"')]*)?/gi) ?? [];
  return [...new Set(found.map((l) => l.replace(/[.,;:]+$/, "")))];
}

// ---------------------------------------------------------------------------
// Asset matching: which company a task is about, from its text
// ---------------------------------------------------------------------------
export type MatchAsset = { id: string; name: string; url: string | null; parent_id: string | null; attention: Attention };

// First words too generic to identify a company on their own.
const GENERIC = new Set(["smart", "prime", "king's", "kings", "the", "mispar school", "mispar church", "mispar corporate"]);

type Pattern = { asset: MatchAsset; re: RegExp; rank: number };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildAssetMatcher(assets: MatchAsset[]): (text: string) => MatchAsset | null {
  const patterns: Pattern[] = [];
  const firstWordOwners = new Map<string, MatchAsset[]>();

  for (const a of assets) {
    // 1. Full name, e.g. "Mispar Technologies", "ShieldVase Marketplace".
    patterns.push({ asset: a, re: new RegExp(`\\b${escape(a.name.toLowerCase())}\\b`), rank: 3 });
    // 2. Its exact host, e.g. "studybridge.mispartechnologies.com".
    if (a.url) {
      const host = a.url.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "").toLowerCase();
      if (host) patterns.push({ asset: a, re: new RegExp(`\\b${escape(host)}\\b`), rank: 2 });
    }
    // 3. A distinctive first word, e.g. "Mailnitio", "RevEd", "RoomCraft".
    const first = a.name.toLowerCase().split(/\s+/)[0];
    if (first && first.length >= 3 && !GENERIC.has(first)) firstWordOwners.set(first, [...(firstWordOwners.get(first) ?? []), a]);
  }
  for (const [word, owners] of firstWordOwners) {
    // Shared first word ("Mispar …", "NatureFusion …", "OJA …"): it means the parent company.
    const owner = owners.length === 1 ? owners[0] : (owners.find((o) => !o.parent_id) ?? null);
    if (owner) patterns.push({ asset: owner, re: new RegExp(`(^|[^a-z0-9])${escape(word)}(?![a-z0-9])`), rank: 1 });
  }

  return (text: string) => {
    const t = text.toLowerCase();
    let best: { asset: MatchAsset; rank: number; len: number; at: number } | null = null;
    for (const p of patterns) {
      const m = p.re.exec(t);
      if (!m) continue;
      const cand = { asset: p.asset, rank: p.rank, len: m[0].length, at: m.index };
      if (!best || cand.rank > best.rank || (cand.rank === best.rank && (cand.len > best.len || (cand.len === best.len && cand.at < best.at)))) best = cand;
    }
    return best?.asset ?? null;
  };
}

// ---------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------
export type ImportTask = {
  import_key: string;
  task_date: ISODate;
  title: string;
  column: TaskKind;
  status: string;
  asset_id: string | null;
  kind: TaskKind;
  kind_overridden: boolean;
  links: string[];
};
export type ImportBacklog = { import_key: string; title: string; asset_id: string | null; links: string[]; firstSeen: ISODate | null };

export type SheetImport = {
  tasks: ImportTask[];
  backlog: ImportBacklog[];
  days: ISODate[];
  warnings: string[];
};

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

export function parseSignalSheet(csv: string, assets: MatchAsset[]): SheetImport {
  const rows = parseCsv(csv);
  const warnings: string[] = [];
  const headerIdx = rows.findIndex((r) => {
    const cells = r.map((c) => c.trim().toLowerCase());
    return cells.includes("date") && cells.includes("signal") && cells.includes("noise");
  });
  if (headerIdx < 0) {
    return { tasks: [], backlog: [], days: [], warnings: ['No header row with "Date", "Signal" and "Noise" found. Download the Signal/Noise tab as CSV.'] };
  }

  const header = rows[headerIdx].map((c) => c.trim().toLowerCase());
  const col = {
    date: header.indexOf("date"),
    signal: header.indexOf("signal"),
    noise: header.indexOf("noise"),
    companies: header.indexOf("companies"),
  };
  // Each Status column sits right after the text it describes.
  const statusAfter = (i: number) => (header[i + 1] === "status" ? i + 1 : -1);
  const signalStatus = statusAfter(col.signal);
  const noiseStatus = statusAfter(col.noise);
  // The unlabelled list right of "Companies" (column H in John's sheet).
  const backlogCol = col.companies >= 0 ? col.companies + 1 : Math.max(col.noise, noiseStatus) + 2;

  const match = buildAssetMatcher(assets);
  const tasks: ImportTask[] = [];
  const backlog = new Map<string, ImportBacklog>();
  const days = new Set<ISODate>();
  const ordinal = new Map<string, number>();
  const unknownStatuses = new Set<string>();
  let date: ISODate | null = null;

  rows.slice(headerIdx + 1).forEach((r, i) => {
    const cell = (c: number) => (c >= 0 && c < r.length ? norm(r[c] ?? "") : "");
    const dateCell = cell(col.date);
    if (dateCell) {
      const parsed = parseSheetDate(dateCell);
      if (parsed) date = parsed;
      else warnings.push(`Row ${headerIdx + i + 2}: couldn't read the date "${dateCell}".`);
    }

    const backlogText = cell(backlogCol);
    if (backlogText) {
      const key = `sheet:h:${hash(backlogText.toLowerCase())}`;
      if (!backlog.has(key)) {
        backlog.set(key, { import_key: key, title: backlogText, asset_id: match(backlogText)?.id ?? null, links: extractLinks(backlogText), firstSeen: date });
      }
    }

    if (!date) return; // rows above the first dated row
    for (const [section, textCol, statusCol] of [
      ["signal", col.signal, signalStatus],
      ["noise", col.noise, noiseStatus],
    ] as const) {
      const title = cell(textCol);
      if (!title) continue;
      const { status, known } = mapSheetStatus(cell(statusCol));
      if (!known) unknownStatuses.add(cell(statusCol));
      const asset = match(title);
      const derived = defaultTaskKind(asset?.attention);
      const n = (ordinal.get(`${date}:${section}`) ?? 0) + 1;
      ordinal.set(`${date}:${section}`, n);
      days.add(date);
      tasks.push({
        import_key: `sheet:${date}:${section === "signal" ? "s" : "n"}:${n}`,
        task_date: date,
        title,
        column: section,
        status,
        asset_id: asset?.id ?? null,
        // The column it was written in is the truth; pin it when the asset would say otherwise.
        kind: section,
        kind_overridden: derived !== section,
        links: extractLinks(title),
      });
    }
  });

  if (unknownStatuses.size) warnings.push(`Unrecognised statuses imported as "To do": ${[...unknownStatuses].map((s) => `"${s}"`).join(", ")}.`);
  return { tasks, backlog: [...backlog.values()], days: [...days].sort(), warnings };
}
