import { describe, expect, it } from "vitest";
import { buildAssetMatcher, extractLinks, mapSheetStatus, parseCsv, parseSheetDate, parseSignalSheet, type MatchAsset } from "./signal-sheet";

const A = (id: string, name: string, attention: MatchAsset["attention"], url: string | null = null, parent_id: string | null = null): MatchAsset => ({ id, name, url, parent_id, attention });
const ASSETS: MatchAsset[] = [
  A("mispar", "Mispar Technologies", "active", "https://mispartechnologies.com"),
  A("smart", "Smart Attendance", "active", null, "mispar"),
  A("mailnitio", "Mailnitio", "active", "https://mailnitio.com", "mispar"),
  A("school", "Mispar School", "maintenance", "https://school.mispartechnologies.com", "mispar"),
  A("studybridge", "StudyBridge", "maintenance", "https://studybridge.mispartechnologies.com", "mispar"),
  A("ednitio", "Ednitio Management Technologies", "active", "https://sms.ednitio.com"),
  A("nfe", "NatureFusion Enterprise", "active", "https://naturefusione.lovable.app"),
  A("nfe-live", "NatureFusion Livestock Marketplace", "maintenance", "https://nfe-livestock-marketplace.lovable.app", "nfe"),
  A("oja", "OJA Technologies", "maintenance", "https://oja.ignitiohub.com"),
  A("ojapay", "OJA Payment Ledger", "maintenance", null, "oja"),
  A("dinero", "DineroSteppers", "maintenance", "https://steppers.ignitiohub.com"),
  A("reved", "RevEd Technologies", "partnership", "https://reved-technologies.vercel.app"),
  A("polbaby", "Politicalbaby", "partnership", "https://politicalbaby.ignitiohub.com"),
  A("prime", "Prime Business", "partnership", "https://getprime.app"),
  A("shieldvase", "ShieldVase Marketplace", "work", "https://shieldvase.io"),
  A("roomcraft", "RoomCraft Marketplace", "work", "https://roomcraft.tech"),
];

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, commas and newlines inside cells", () => {
    expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\r\nx,,z\n')).toEqual([
      ["a", "b, c", 'say "hi"', "two\nlines"],
      ["x", "", "z"],
    ]);
  });
  it("strips a BOM", () => {
    expect(parseCsv("﻿Date,Signal")).toEqual([["Date", "Signal"]]);
  });
});

describe("parseSheetDate", () => {
  it("reads the sheet's formats", () => {
    expect(parseSheetDate("November 16, 2026")).toBe("2026-11-16");
    expect(parseSheetDate("December 1, 2026")).toBe("2026-12-01");
    expect(parseSheetDate("Nov 7, 2026")).toBe("2026-11-07");
    expect(parseSheetDate("16 November 2026")).toBe("2026-11-16");
    expect(parseSheetDate("Monday, November 16, 2026")).toBe("2026-11-16");
    expect(parseSheetDate("2026-11-16")).toBe("2026-11-16");
    expect(parseSheetDate("16/11/2026")).toBe("2026-11-16");
  });
  it("rejects nonsense and impossible dates", () => {
    expect(parseSheetDate("")).toBeNull();
    expect(parseSheetDate("Companies")).toBeNull();
    expect(parseSheetDate("February 30, 2027")).toBeNull();
  });
});

describe("mapSheetStatus", () => {
  it("maps the sheet's words, typos included", () => {
    expect(mapSheetStatus("Done").status).toBe("done");
    expect(mapSheetStatus("Dnoe").status).toBe("done");
    expect(mapSheetStatus("Started").status).toBe("in_progress");
    expect(mapSheetStatus("Partial").status).toBe("partial");
    expect(mapSheetStatus("").status).toBe("todo");
    expect(mapSheetStatus("maybe")).toEqual({ status: "todo", known: false });
  });
});

describe("extractLinks", () => {
  it("finds URLs and bare domains", () => {
    expect(extractLinks("Continue making changes on politicalbaby.ignitiohub.com")).toEqual(["politicalbaby.ignitiohub.com"]);
    expect(extractLinks("Continue application to https://usaskca.elluciancrmrecruit.com/Apply/ now")).toEqual(["https://usaskca.elluciancrmrecruit.com/Apply/"]);
    expect(extractLinks("Complete migration from Lovable to Supabase")).toEqual([]);
  });
});

describe("buildAssetMatcher", () => {
  const match = buildAssetMatcher(ASSETS);
  const id = (t: string) => match(t)?.id ?? null;

  it("matches by distinctive name", () => {
    expect(id("Send a reminder to ARM regading Mailnitio Technologies")).toBe("mailnitio");
    expect(id("CONTINUE IMPLEMENTATION ON REVED TECHNOLOGIES")).toBe("reved");
    expect(id("Continue with errors fixing on RoomCraft GoogleFlow workflow")).toBe("roomcraft");
    expect(id("Design Spec-Driven Architecture of ShieldVase Mobile Application")).toBe("shieldvase");
    expect(id("Prepare a proposal docuemtn for fittrybe from DineroSteppers")).toBe("dinero");
  });
  it("matches by host, which beats a shared first word", () => {
    expect(id("Send a reminder about presenting studybridge.mispartechnologies.com")).toBe("studybridge");
    expect(id("Complete all pending v1 changes for sms.ednitio.com")).toBe("ednitio");
    expect(id("Continue making changes on politicalbaby.ignitiohub.com")).toBe("polbaby");
  });
  it("a shared first word means the parent company", () => {
    expect(id("Review Q4 Mispar Technologies Roadmap")).toBe("mispar");
    expect(id("Collate links of videos and images for NFE LivestockMarketplace")).toBeNull();
    expect(id("Continue the NatureFusion rollout")).toBe("nfe");
  });
  it("ignores generic first words and returns null when nothing matches", () => {
    expect(id("Complete 'Speaking Sample' Duolingo Test")).toBeNull();
    expect(id("Prime the pump")).toBeNull();
  });
});

const SHEET = [
  "Date,Days,Signal,Status,Noise,Status,Companies,",
  '"November 16, 2026",334,Implement phased plan on offline mode feature for DineroSteppers and setup,Done,Continue with errors fixing on RoomCraft GoogleFlow workflow,Done,,"Complete Practice Lesson on Duolingo English Test (Write About the Photo)"',
  ",,Continue making changes on politicalbaby.ignitiohub.com,Done,,,,Continue making changes for revedtechnologies",
  "\"November 17, 2026\",333,Complete 'Speaking Sample' Duolingo Test,Dnoe,COntinue making changes on StudyBridge Application,,,Continue Application to Northeastern University for Ziga",
  ",,review jolomonson-os application on what is pending,,Research on better alternative for image generation for RoomCraft Application,Done,,Apply for Mozilla Foundation",
  "\"November 18, 2026\",332,Setup Azure Portal for Mailnitio Application,Started,Review Q4 Mispar Technologies Roadmap,,Ednitio Management Technologies,",
  ",,CONTINUE IMPLEMENTATION ON REVED TECHNOLOGIES,Partial,Send the proposal of DineroSteppers x Fittrybe,Done,RevEd Technologies,Continue making changes for revedtechnologies",
  ",,,,,,Mispar Technologies,",
  "\"November 22, 2026\",328,,,,,DineroSteppers Application,",
].join("\n");

describe("parseSignalSheet", () => {
  const r = parseSignalSheet(SHEET, ASSETS);

  it("finds every task and inherits merged dates", () => {
    expect(r.tasks).toHaveLength(11);
    expect(r.days).toEqual(["2026-11-16", "2026-11-17", "2026-11-18"]);
    expect(r.tasks.filter((t) => t.task_date === "2026-11-16").map((t) => t.title)).toEqual([
      "Implement phased plan on offline mode feature for DineroSteppers and setup",
      "Continue with errors fixing on RoomCraft GoogleFlow workflow",
      "Continue making changes on politicalbaby.ignitiohub.com",
    ]);
  });

  it("keeps each task in the column it was written in", () => {
    const azure = r.tasks.find((t) => t.title.startsWith("Setup Azure"))!;
    expect(azure).toMatchObject({ column: "signal", kind: "signal", kind_overridden: false, status: "in_progress", asset_id: "mailnitio" });
    // Signal column, but RoomCraft is a work asset (default noise): pinned.
    const reved = r.tasks.find((t) => t.title.startsWith("CONTINUE IMPLEMENTATION"))!;
    expect(reved).toMatchObject({ kind: "signal", kind_overridden: true, status: "partial", asset_id: "reved" });
    // Noise column with an active asset: pinned to noise.
    const roadmap = r.tasks.find((t) => t.title.startsWith("Review Q4"))!;
    expect(roadmap).toMatchObject({ kind: "noise", kind_overridden: true, asset_id: "mispar", status: "todo" });
  });

  it("maps statuses including the typo", () => {
    expect(r.tasks.find((t) => t.title.includes("Speaking Sample"))?.status).toBe("done");
  });

  it("builds stable import keys per day, column and position", () => {
    expect(r.tasks.filter((t) => t.task_date === "2026-11-18").map((t) => t.import_key)).toEqual([
      "sheet:2026-11-18:s:1",
      "sheet:2026-11-18:n:1",
      "sheet:2026-11-18:s:2",
      "sheet:2026-11-18:n:2",
    ]);
    expect(new Set(r.tasks.map((t) => t.import_key)).size).toBe(r.tasks.length);
  });

  it("collects the column-H list once per distinct item, ignoring Companies", () => {
    expect(r.backlog.map((b) => b.title)).toEqual([
      "Complete Practice Lesson on Duolingo English Test (Write About the Photo)",
      "Continue making changes for revedtechnologies",
      "Continue Application to Northeastern University for Ziga",
      "Apply for Mozilla Foundation",
    ]);
    expect(r.backlog[0].firstSeen).toBe("2026-11-16");
  });

  it("explains a CSV without the expected header", () => {
    const bad = parseSignalSheet("a,b,c\n1,2,3", ASSETS);
    expect(bad.tasks).toHaveLength(0);
    expect(bad.warnings[0]).toMatch(/header/);
  });
});
