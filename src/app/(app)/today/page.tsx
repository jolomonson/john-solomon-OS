import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/page-skeleton";
import { requireUser } from "@/lib/auth";
import { ATTENTION_ORDER } from "@/lib/attention";
import { assetsRepo } from "@/lib/data/assets";
import { optionSetsRepo } from "@/lib/data/option-sets";
import { getSettings } from "@/lib/data/settings";
import { tasksRepo } from "@/lib/data/tasks";
import { addDays, daysLeft, dayNumber, isISODate, programClock, programQuarter } from "@/lib/dates";
import { summarizeDay } from "@/lib/tasks/day";
import { DayBoard, type BoardAsset, type DayHistory } from "./day-board";

export const metadata: Metadata = { title: "Today" };

const HISTORY_DAYS = 14;

/** Static shell; per-user data streams in behind Suspense (Cache Components). */
export default function TodayPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TodayContent searchParams={searchParams} />
    </Suspense>
  );
}

async function TodayContent({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const [{ db }, settings, params] = await Promise.all([requireUser(), getSettings(), searchParams]);
  const clock = programClock(settings);
  const date = params.date && isISODate(params.date) ? params.date : clock.today;
  const historyFrom = addDays(date, -(HISTORY_DAYS - 1));

  const [tasks, assets, statuses, focus, range, yesterday] = await Promise.all([
    tasksRepo.listForDate(db, date),
    assetsRepo.list(db),
    optionSetsRepo.listBySet(db, "task_status"),
    assetsRepo.focus(db, { filters: [{ column: "attention", op: "eq", value: "active" }] }),
    tasksRepo.listBetween(db, historyFrom, date),
    tasksRepo.listForDate(db, addDays(date, -1)),
  ]);

  const boardAssets: BoardAsset[] = assets
    .map((a) => ({ id: a.id, name: a.name, attention: a.attention as BoardAsset["attention"] }))
    .sort((a, b) => ATTENTION_ORDER.indexOf(a.attention) - ATTENTION_ORDER.indexOf(b.attention) || a.name.localeCompare(b.name));

  const history: DayHistory[] = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const d = addDays(historyFrom, i);
    const s = summarizeDay(range.filter((t) => t.task_date === d));
    return { date: d, signalDone: s.signal.done, signalTotal: s.signal.total, noiseDone: s.noise.done, noiseTotal: s.noise.total };
  });

  return (
    <DayBoard
      // Remount per day so local optimistic state never leaks between days.
      key={date}
      date={date}
      today={clock.today}
      dayNumber={dayNumber(settings.start_date, date)}
      daysLeft={daysLeft(settings.end_date, date)}
      quarter={programQuarter(date, settings.start_date, settings.end_date)}
      initialTasks={tasks}
      assets={boardAssets}
      statuses={statuses.map((s) => ({ value: s.value, label: s.label, color: s.color }))}
      focus={focus.map((f) => ({ id: f.asset_id ?? f.name ?? "", name: f.name ?? "", oneThing: f.one_thing, missing: !!f.missing_one_thing }))}
      yesterdayOpen={yesterday.filter((t) => t.status !== "done" && t.status !== "carried").length}
      history={history}
    />
  );
}
