import { describe, expect, it } from "vitest";
import { buildInsights } from "./insights";

type T = Parameters<typeof buildInsights>[0][number];
const t = (task_date: string, kind: "signal" | "noise", status = "todo", extra: Partial<T> = {}): T => ({
  task_date,
  kind,
  status,
  is_top3: false,
  asset_id: null,
  ...extra,
});

describe("buildInsights", () => {
  it("fills every day in the range, including empty ones", () => {
    const r = buildInsights([t("2026-11-17", "signal", "done")], "2026-11-15", "2026-11-19");
    expect(r.days.map((d) => d.date)).toEqual(["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"]);
    expect(r.days[2]).toMatchObject({ signalDone: 1, signalTotal: 1, signalRate: 1 });
    expect(r.days[0].signalRate).toBeNull();
    expect(r.totals.activeDays).toBe(1);
  });

  it("ignores carried tasks for completion but counts them", () => {
    const r = buildInsights([t("2026-11-18", "signal", "carried"), t("2026-11-19", "signal", "done")], "2026-11-18", "2026-11-19");
    expect(r.totals.signalTotal).toBe(1);
    expect(r.totals.carried).toBe(1);
  });

  it("computes a rolling 7-day signal rate", () => {
    const tasks = [t("2026-11-13", "signal", "done"), t("2026-11-13", "signal"), t("2026-11-19", "signal", "done"), t("2026-11-19", "signal", "done")];
    const r = buildInsights(tasks, "2026-11-13", "2026-11-19");
    expect(r.days.at(-1)?.signalRate7).toBe(0.75);
  });

  it("counts the streak back from yesterday when today has no signal done yet", () => {
    const tasks = [
      t("2026-11-15", "signal", "done"),
      t("2026-11-17", "signal", "done"),
      t("2026-11-18", "signal", "done"),
      t("2026-11-19", "signal", "todo"),
    ];
    const r = buildInsights(tasks, "2026-11-14", "2026-11-19");
    expect(r.streak).toBe(2);
    expect(r.bestStreak).toBe(2);
  });

  it("includes today in the streak once a signal is done", () => {
    const r = buildInsights([t("2026-11-18", "signal", "done"), t("2026-11-19", "signal", "done")], "2026-11-18", "2026-11-19");
    expect(r.streak).toBe(2);
  });

  it("tallies top 3 and per-asset focus", () => {
    const r = buildInsights(
      [
        t("2026-11-19", "signal", "done", { is_top3: true, asset_id: "a" }),
        t("2026-11-19", "signal", "todo", { is_top3: true, asset_id: "a" }),
        t("2026-11-19", "noise", "done", { asset_id: "b" }),
      ],
      "2026-11-19",
      "2026-11-19",
    );
    expect(r.totals).toMatchObject({ top3Done: 1, top3Total: 2, noiseDone: 1 });
    expect(r.byAsset).toEqual([
      { assetId: "a", signalDone: 1, signalTotal: 2, noiseDone: 0, noiseTotal: 0 },
      { assetId: "b", signalDone: 0, signalTotal: 0, noiseDone: 1, noiseTotal: 1 },
    ]);
  });
});
