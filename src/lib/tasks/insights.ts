import { addDays, type ISODate } from "@/lib/dates";
import { CARRIED_STATUS, DONE_STATUS, type DayTask } from "./day";

export type InsightDay = {
  date: ISODate;
  signalDone: number;
  signalTotal: number;
  noiseDone: number;
  noiseTotal: number;
  top3Done: number;
  top3Total: number;
  /** Signal completion for the day (0–1), null when no signal was planned. */
  signalRate: number | null;
  /** Rolling 7-day signal completion (0–1), null when the window has no signal. */
  signalRate7: number | null;
};

export type AssetFocusRow = { assetId: string | null; signalDone: number; signalTotal: number; noiseDone: number; noiseTotal: number };

export type Insights = {
  days: InsightDay[];
  totals: {
    signalDone: number;
    signalTotal: number;
    noiseDone: number;
    noiseTotal: number;
    top3Done: number;
    top3Total: number;
    carried: number;
    /** Days in the range with at least one task logged. */
    activeDays: number;
  };
  /** Consecutive days, ending today (or yesterday if today has none yet), with ≥ 1 signal done. */
  streak: number;
  bestStreak: number;
  byAsset: AssetFocusRow[];
};

/** Per-day and per-asset Signal vs Noise stats for [from, to]. Carried tasks count on the day they finally land. */
export function buildInsights(tasks: Pick<DayTask, "task_date" | "kind" | "status" | "is_top3" | "asset_id">[], from: ISODate, to: ISODate): Insights {
  const counted = tasks.filter((t) => t.status !== CARRIED_STATUS && t.task_date >= from && t.task_date <= to);
  const byDate = new Map<ISODate, typeof counted>();
  for (const t of counted) byDate.set(t.task_date, [...(byDate.get(t.task_date) ?? []), t]);

  const days: InsightDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const list = byDate.get(d) ?? [];
    const sig = list.filter((t) => t.kind === "signal");
    const noi = list.filter((t) => t.kind === "noise");
    const top = list.filter((t) => t.is_top3);
    const signalDone = sig.filter((t) => t.status === DONE_STATUS).length;
    days.push({
      date: d,
      signalDone,
      signalTotal: sig.length,
      noiseDone: noi.filter((t) => t.status === DONE_STATUS).length,
      noiseTotal: noi.length,
      top3Done: top.filter((t) => t.status === DONE_STATUS).length,
      top3Total: top.length,
      signalRate: sig.length ? signalDone / sig.length : null,
      signalRate7: null,
    });
  }
  days.forEach((day, i) => {
    const win = days.slice(Math.max(0, i - 6), i + 1);
    const total = win.reduce((s, w) => s + w.signalTotal, 0);
    day.signalRate7 = total ? win.reduce((s, w) => s + w.signalDone, 0) / total : null;
  });

  const sum = (k: keyof InsightDay) => days.reduce((s, d) => s + (d[k] as number), 0);

  // Streaks: a day "counts" when at least one signal task got done.
  let best = 0;
  let run = 0;
  for (const d of days) {
    run = d.signalDone > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  let streak = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].signalDone === 0) i -= 1; // today isn't over yet
  for (; i >= 0 && days[i].signalDone > 0; i -= 1) streak += 1;

  const assets = new Map<string | null, AssetFocusRow>();
  for (const t of counted) {
    const row = assets.get(t.asset_id) ?? { assetId: t.asset_id, signalDone: 0, signalTotal: 0, noiseDone: 0, noiseTotal: 0 };
    const done = t.status === DONE_STATUS;
    if (t.kind === "signal") {
      row.signalTotal += 1;
      row.signalDone += Number(done);
    } else {
      row.noiseTotal += 1;
      row.noiseDone += Number(done);
    }
    assets.set(t.asset_id, row);
  }

  return {
    days,
    totals: {
      signalDone: sum("signalDone"),
      signalTotal: sum("signalTotal"),
      noiseDone: sum("noiseDone"),
      noiseTotal: sum("noiseTotal"),
      top3Done: sum("top3Done"),
      top3Total: sum("top3Total"),
      carried: tasks.filter((t) => t.status === CARRIED_STATUS && t.task_date >= from && t.task_date <= to).length,
      activeDays: days.filter((d) => d.signalTotal + d.noiseTotal > 0).length,
    },
    streak,
    bestStreak: best,
    byAsset: [...assets.values()].sort((a, b) => b.signalDone + b.noiseDone - (a.signalDone + a.noiseDone) || b.signalTotal - a.signalTotal),
  };
}
