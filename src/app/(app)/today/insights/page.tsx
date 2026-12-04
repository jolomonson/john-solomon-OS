import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/page-skeleton";
import { requireUser } from "@/lib/auth";
import { assetsRepo } from "@/lib/data/assets";
import { getSettings } from "@/lib/data/settings";
import { tasksRepo } from "@/lib/data/tasks";
import { addDays, programClock, type ISODate } from "@/lib/dates";
import { buildInsights } from "@/lib/tasks/insights";
import { TodayTabs } from "../today-tabs";
import { InsightsView, type RangeKey } from "./insights-view";

export const metadata: Metadata = { title: "Insights" };

const RANGES: Record<Exclude<RangeKey, "all">, number> = { "7": 7, "30": 30, "90": 90 };

export default function InsightsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InsightsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InsightsContent({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const [{ db }, settings, params] = await Promise.all([requireUser(), getSettings(), searchParams]);
  const { today } = programClock(settings);
  const range: RangeKey = params.range === "all" || (params.range && params.range in RANGES) ? (params.range as RangeKey) : "30";
  const start = settings.start_date as ISODate;
  const from = range === "all" ? (start < today ? start : today) : addDays(today, -(RANGES[range] - 1));

  const [tasks, assets] = await Promise.all([tasksRepo.listBetween(db, from, today), assetsRepo.list(db, { includeKilled: true })]);
  const insights = buildInsights(tasks, from, today);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-2">
        <h1 className="text-lg font-semibold tracking-tight">Signal vs Noise</h1>
        <p className="text-sm text-muted-foreground">How your days are actually going: discipline, focus and where the hours went.</p>
      </div>
      <TodayTabs current="insights" />
      <InsightsView
        range={range}
        insights={insights}
        assets={assets.map((a) => ({ id: a.id, name: a.name, attention: a.attention }))}
      />
    </div>
  );
}
