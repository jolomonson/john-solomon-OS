import { describe, expect, it } from "vitest";
import { carryCandidates, groupTasks, isOpen, kindForSection, matchesSearch, sortDayTasks, summarizeDay, type DayTask } from "./day";

let n = 0;
function task(p: Partial<DayTask>): DayTask {
  n += 1;
  return {
    id: `t${n}`,
    title: `Task ${n}`,
    task_date: "2026-11-19",
    kind: "signal",
    kind_overridden: false,
    asset_id: null,
    status: "todo",
    status_note: null,
    priority: "medium",
    is_top3: false,
    links: [],
    notes: null,
    carried_from: null,
    created_at: `2026-11-19T08:00:${String(n).padStart(2, "0")}Z`,
    ...p,
  };
}

describe("isOpen", () => {
  it("treats done and carried as closed", () => {
    expect(isOpen("todo")).toBe(true);
    expect(isOpen("in_progress")).toBe(true);
    expect(isOpen("blocked")).toBe(true);
    expect(isOpen("done")).toBe(false);
    expect(isOpen("carried")).toBe(false);
  });
});

describe("summarizeDay", () => {
  it("counts signal and noise separately and ignores carried tasks", () => {
    const s = summarizeDay([
      task({ status: "done", is_top3: true }),
      task({ status: "todo", is_top3: true }),
      task({ status: "carried" }),
      task({ kind: "noise", status: "done" }),
      task({ kind: "noise" }),
    ]);
    expect(s.signal).toEqual({ total: 2, done: 1, open: 1, pct: 0.5 });
    expect(s.noise).toEqual({ total: 2, done: 1, open: 1, pct: 0.5 });
    expect(s.top3).toEqual({ total: 2, done: 1 });
    expect(s.signalShareOfDone).toBe(0.5);
  });

  it("handles an empty day", () => {
    const s = summarizeDay([]);
    expect(s.signal.pct).toBe(0);
    expect(s.signalShareOfDone).toBeNull();
  });
});

describe("sortDayTasks", () => {
  it("puts top 3 first, done last, then priority, then creation order", () => {
    const a = task({ title: "a" });
    const b = task({ title: "b", priority: "high" });
    const c = task({ title: "c", status: "done", priority: "high" });
    const d = task({ title: "d", is_top3: true, priority: "low" });
    expect(sortDayTasks([a, b, c, d]).map((t) => t.title)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("groupTasks", () => {
  const assets = [
    { id: "mispar", name: "Mispar Technologies" },
    { id: "ednitio", name: "Ednitio" },
  ];
  const statuses = [
    { value: "todo", label: "To do" },
    { value: "done", label: "Done" },
  ];

  it("groups by asset in asset order with No asset last", () => {
    const groups = groupTasks(
      [task({ asset_id: null }), task({ asset_id: "ednitio" }), task({ asset_id: "mispar" }), task({ asset_id: "mispar" })],
      "asset",
      { assets, statuses },
    );
    expect(groups.map((g) => [g.label, g.tasks.length])).toEqual([
      ["Mispar Technologies", 2],
      ["Ednitio", 1],
      ["No asset", 1],
    ]);
  });

  it("groups by status in option order", () => {
    const groups = groupTasks([task({ status: "done" }), task({ status: "todo" })], "status", { assets, statuses });
    expect(groups.map((g) => g.label)).toEqual(["To do", "Done"]);
  });

  it("returns one group when not grouping", () => {
    expect(groupTasks([task({}), task({})], "none", { assets, statuses })).toHaveLength(1);
  });
});

describe("carryCandidates", () => {
  it("returns only open tasks", () => {
    const open = task({ status: "in_progress" });
    expect(carryCandidates([open, task({ status: "done" }), task({ status: "carried" })])).toEqual([open]);
  });
});

describe("kindForSection", () => {
  it("lets the database derive kind when the section matches the asset default", () => {
    expect(kindForSection("signal", "active")).toEqual({});
    expect(kindForSection("noise", "maintenance")).toEqual({});
    expect(kindForSection("signal", null)).toEqual({});
  });

  it("pins kind when the section differs from the asset default", () => {
    expect(kindForSection("signal", "work")).toEqual({ kind: "signal", kind_overridden: true });
    expect(kindForSection("noise", "active")).toEqual({ kind: "noise", kind_overridden: true });
    expect(kindForSection("noise", null)).toEqual({ kind: "noise", kind_overridden: true });
  });
});

describe("matchesSearch", () => {
  it("matches title, notes, links and asset name case-insensitively", () => {
    const t = task({ title: "Setup Azure Portal", notes: "for Mailnitio", links: ["https://politicalbaby.ignitiohub.com"] });
    expect(matchesSearch(t, "azure")).toBe(true);
    expect(matchesSearch(t, "MAILNITIO")).toBe(true);
    expect(matchesSearch(t, "politicalbaby")).toBe(true);
    expect(matchesSearch(t, "ednitio", "Ednitio Management")).toBe(true);
    expect(matchesSearch(t, "roomcraft")).toBe(false);
    expect(matchesSearch(t, "  ")).toBe(true);
  });
});
