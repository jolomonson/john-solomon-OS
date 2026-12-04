import { describe, expect, it } from "vitest";
import { summarizeGoals, yearElapsed } from "./dashboard";

describe("summarizeGoals", () => {
  const cats = [
    { value: "A", label: "A. Business" },
    { value: "B", label: "B. Money" },
    { value: "E", label: "E. Life" },
  ];

  it("averages only measurable goals and keeps option order", () => {
    const s = summarizeGoals(
      [
        { category: "B", status: "in_progress", progress: 0.5 },
        { category: "B", status: "not_started", progress: 0 },
        { category: "B", status: "not_started", progress: null },
        { category: "A", status: "done", progress: null },
        { category: "A", status: "dropped", progress: 1 },
      ],
      cats,
    );
    expect(s.map((c) => c.category)).toEqual(["A", "B", "E"]);
    expect(s[1]).toMatchObject({ goals: 3, measured: 2, progress: 0.25, inProgress: 1 });
    expect(s[0]).toMatchObject({ goals: 1, measured: 0, progress: null, done: 1 }); // dropped goal ignored
    expect(s[2]).toMatchObject({ goals: 0, progress: null });
  });
});

describe("yearElapsed", () => {
  it("is 0 on day 1 and clamps to [0, 1]", () => {
    expect(yearElapsed(1, 365)).toBe(0);
    expect(yearElapsed(50, 365)).toBeCloseTo(49 / 365);
    expect(yearElapsed(400, 365)).toBe(1);
    expect(yearElapsed(-3, 365)).toBe(0);
  });
});
