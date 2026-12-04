import type { ISODate } from "@/lib/dates";
import { defaultTaskKind, type TaskKind } from "@/lib/rules";
import type { Attention } from "@/lib/schemas/portfolio";

/** The fields of a task the day board needs (a subset of Row<"tasks">). */
export type DayTask = {
  id: string;
  title: string;
  task_date: ISODate;
  kind: TaskKind | string;
  kind_overridden: boolean;
  asset_id: string | null;
  status: string;
  status_note: string | null;
  priority: "high" | "medium" | "low" | string;
  is_top3: boolean;
  links: string[];
  notes: string | null;
  carried_from: string | null;
  created_at: string;
};

export const DONE_STATUS = "done";
export const CARRIED_STATUS = "carried";
export const MAX_TOP3 = 3;

/** Done and carried tasks are closed; everything else (to do, started, blocked…) is still open. */
export function isOpen(status: string): boolean {
  return status !== DONE_STATUS && status !== CARRIED_STATUS;
}

export type KindSummary = { total: number; done: number; open: number; pct: number };
export type DaySummary = {
  signal: KindSummary;
  noise: KindSummary;
  top3: { total: number; done: number };
  /** Share of today's finished work that was signal (0–1), null when nothing is done. */
  signalShareOfDone: number | null;
};

function kindSummary(tasks: DayTask[]): KindSummary {
  // Carried tasks moved to another day, so they don't count for this one.
  const counted = tasks.filter((t) => t.status !== CARRIED_STATUS);
  const done = counted.filter((t) => t.status === DONE_STATUS).length;
  return { total: counted.length, done, open: counted.length - done, pct: counted.length ? done / counted.length : 0 };
}

export function summarizeDay(tasks: DayTask[]): DaySummary {
  const signal = kindSummary(tasks.filter((t) => t.kind === "signal"));
  const noise = kindSummary(tasks.filter((t) => t.kind === "noise"));
  const top3 = tasks.filter((t) => t.is_top3);
  const doneTotal = signal.done + noise.done;
  return {
    signal,
    noise,
    top3: { total: top3.length, done: top3.filter((t) => t.status === DONE_STATUS).length },
    signalShareOfDone: doneTotal ? signal.done / doneTotal : null,
  };
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Top 3 first, then open before closed, then priority, then the order they were written. */
export function sortDayTasks<T extends DayTask>(tasks: T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      Number(b.is_top3) - Number(a.is_top3) ||
      Number(!isOpen(a.status)) - Number(!isOpen(b.status)) ||
      (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1) ||
      a.created_at.localeCompare(b.created_at),
  );
}

export type GroupBy = "none" | "asset" | "status";
export type TaskGroup<T> = { key: string; label: string; tasks: T[] };

/**
 * Splits one section's tasks into groups. Groups follow the given asset order
 * (attention, then name) or status order (option_sets sort); "No asset" goes last.
 */
export function groupTasks<T extends DayTask>(
  tasks: T[],
  by: GroupBy,
  ctx: { assets: { id: string; name: string }[]; statuses: { value: string; label: string }[] },
): TaskGroup<T>[] {
  const sorted = sortDayTasks(tasks);
  if (by === "none") return [{ key: "all", label: "", tasks: sorted }];

  const order =
    by === "asset"
      ? ctx.assets.map((a) => ({ key: a.id, label: a.name }))
      : ctx.statuses.map((s) => ({ key: s.value, label: s.label }));
  const keyOf = (t: T) => (by === "asset" ? (t.asset_id ?? "") : t.status);

  const buckets = new Map<string, T[]>();
  for (const t of sorted) {
    const k = keyOf(t);
    buckets.set(k, [...(buckets.get(k) ?? []), t]);
  }

  const groups: TaskGroup<T>[] = [];
  for (const { key, label } of order) {
    const list = buckets.get(key);
    if (list?.length) groups.push({ key, label, tasks: list });
    buckets.delete(key);
  }
  // Anything not in the known order (no asset, a killed asset, an archived status).
  for (const [key, list] of buckets) {
    groups.push({ key: key || "none", label: key ? (by === "status" ? key : "Other") : "No asset", tasks: list });
  }
  return groups;
}

/** Tasks still open on a day: the ones "carry over" moves to the next day. */
export function carryCandidates<T extends DayTask>(tasks: T[]): T[] {
  return tasks.filter((t) => isOpen(t.status));
}

/**
 * Which `kind` to send when adding a task to a section. Omitting it lets the
 * database derive it from the asset (and re-derive if the asset's attention
 * changes); sending it pins the task to that section.
 */
export function kindForSection(
  section: TaskKind,
  assetAttention: Attention | null | undefined,
): { kind?: TaskKind; kind_overridden?: boolean } {
  return defaultTaskKind(assetAttention) === section ? {} : { kind: section, kind_overridden: true };
}

/** Free-text filter used by the board's search box. */
export function matchesSearch(t: DayTask, query: string, assetName?: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [t.title, t.status_note, t.notes, assetName, ...t.links].some((s) => s?.toLowerCase().includes(q));
}
