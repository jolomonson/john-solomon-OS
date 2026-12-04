import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { PageSkeleton } from "@/components/page-skeleton";
import { RefreshOnFocus } from "@/components/refresh-on-focus";
import { requireUser } from "@/lib/auth";
import { ATTENTION_STYLE } from "@/lib/attention";
import { summarizeGoals, yearElapsed } from "@/lib/dashboard";
import { assetsRepo } from "@/lib/data/assets";
import { backlogRepo } from "@/lib/data/backlog";
import { goalsRepo } from "@/lib/data/goals";
import { monthlySnapshotsRepo } from "@/lib/data/monthly-snapshots";
import { optionSetsRepo } from "@/lib/data/option-sets";
import { getSettings } from "@/lib/data/settings";
import { tasksRepo } from "@/lib/data/tasks";
import { addDays, programClock } from "@/lib/dates";
import { formatNGN, formatPct, formatUSD } from "@/lib/format";
import { MAX_OPEN_TASKS_PER_ASSET_WEEK } from "@/lib/rules";
import { MAX_TOP3, summarizeDay } from "@/lib/tasks/day";
import { buildInsights } from "@/lib/tasks/insights";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Home" };

export default function HomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}

async function HomeContent() {
  const [{ db }, settings] = await Promise.all([requireUser(), getSettings()]);
  const clock = programClock(settings);
  const from30 = addDays(clock.today, -29);

  const [recent, goals, categories, focus, months, backlogOpen, countries] = await Promise.all([
    tasksRepo.listBetween(db, from30, clock.today),
    goalsRepo.listWithProgress(db),
    optionSetsRepo.listBySet(db, "goal_category"),
    assetsRepo.focus(db, { filters: [{ column: "attention", op: "eq", value: "active" }] }),
    monthlySnapshotsRepo.capitalMonthly(db),
    backlogRepo.count(db, { filters: [{ column: "status", op: "eq", value: "open" }] }),
    db.from("countries").select("status"),
  ]);

  const todayTasks = recent.filter((t) => t.task_date === clock.today);
  const day = summarizeDay(todayTasks);
  const insights = buildInsights(recent, from30, clock.today);
  const last7 = insights.days.slice(-7);
  const signal7 = last7.reduce((s, d) => s + d.signalTotal, 0);
  const signalDone7 = last7.reduce((s, d) => s + d.signalDone, 0);
  const strip = insights.days.slice(-14);
  const stripMax = Math.max(1, ...strip.map((d) => d.signalTotal + d.noiseTotal));

  const goalCats = summarizeGoals(
    goals.map((g) => ({ category: g.category ?? "", status: g.status ?? "not_started", progress: g.progress })),
    categories.map((c) => ({ value: c.value, label: c.label })),
  );
  const goalsDone = goals.filter((g) => g.status === "done").length;
  const goalsMoving = goals.filter((g) => g.status === "in_progress").length;

  const latest = [...months].reverse().find((m) => m.liquid_capital_ngn !== null && !m.is_future);
  const elapsed = yearElapsed(clock.day, clock.totalDays);
  const missingOneThing = focus.filter((f) => f.missing_one_thing).length;
  const visited = (countries.data ?? []).filter((c) => c.status === "visited").length;
  const planned = (countries.data ?? []).filter((c) => c.status === "planned" || c.status === "booked").length;

  return (
    <div className="mx-auto max-w-6xl">
      <RefreshOnFocus />
      <div className="mb-4">
        <h1 className="text-lg font-semibold tracking-tight">24 @ 24</h1>
        <p className="text-sm text-muted-foreground">
          {clock.phase === "before" ? `${clock.daysUntilStart} days until it starts` : clock.phase === "ended" ? "The year is complete" : `Day ${clock.day} of ${clock.totalDays} · ${clock.daysLeft} days left · ${clock.quarter}`}
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" title={`${formatPct(elapsed)} of the year has passed`}>
          <div className="h-full rounded-full bg-foreground/70" style={{ width: `${elapsed * 100}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{formatPct(elapsed)} of the year gone. Make the remaining days count.</p>
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {/* ---- Today ---- */}
        <Tile href="/today" title="Today · Signal vs Noise" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="grid grid-cols-3 gap-3">
              <Big label="Signal done" value={`${day.signal.done}/${day.signal.total}`} />
              <Big label="Top 3" value={`${day.top3.done}/${MAX_TOP3}`} />
              <Big label="Streak" value={`${insights.streak}d`} sub={`best ${insights.bestStreak}d`} />
              <Big label="Noise done" value={`${day.noise.done}/${day.noise.total}`} muted />
              <Big label="Signal, last 7 days" value={formatPct(signal7 ? signalDone7 / signal7 : null)} muted />
              <Big label="Backlog" value={String(backlogOpen)} sub="open items" muted />
            </div>
            <div className="flex items-end gap-1" aria-label="Last 14 days: signal and noise done">
              {strip.map((d) => (
                <span key={d.date} className="flex h-16 w-3 flex-col-reverse overflow-hidden rounded-sm bg-muted" title={`${d.date}: signal ${d.signalDone}/${d.signalTotal}, noise ${d.noiseDone}/${d.noiseTotal}`}>
                  <span className="w-full bg-viz-signal" style={{ height: `${(d.signalDone / stripMax) * 100}%` }} />
                  <span className="w-full bg-viz-noise" style={{ height: `${(d.noiseDone / stripMax) * 100}%` }} />
                </span>
              ))}
            </div>
          </div>
          {todayTasks.length === 0 && <p className="mt-3 text-sm text-muted-foreground">Nothing planned yet today. Open the board and set your signal.</p>}
        </Tile>

        {/* ---- Money ---- */}
        <Tile href="/money" title="Money · liquid capital">
          <p className="tabular font-mono text-2xl font-semibold">{formatNGN(latest?.liquid_capital_ngn)}</p>
          <p className="tabular font-mono text-sm text-muted-foreground">{formatUSD(latest?.liquid_capital_usd)}</p>
          <Bar value={latest?.pct_stretch_target ?? 0} className="mt-3" />
          <p className="mt-1 text-xs text-muted-foreground">
            {formatPct(latest?.pct_stretch_target, 4)} of the {formatUSD(settings.stretch_target_usd, { compact: true })} stretch target
            {latest?.is_carried_forward ? " · estimated (no snapshot this month)" : ""}
          </p>
        </Tile>

        {/* ---- Goals ---- */}
        <Tile href="/goals" title="Goals · 24 across 6 areas" className="lg:col-span-2">
          <ul className="grid gap-2 sm:grid-cols-2">
            {goalCats.map((c) => (
              <li key={c.category} className="grid gap-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">{c.label}</span>
                  <span className="tabular shrink-0 font-mono text-xs text-muted-foreground">{c.progress === null ? `${c.goals} goals` : formatPct(c.progress)}</span>
                </div>
                <Bar value={c.progress ?? 0} dim={c.progress === null} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            {goalsDone} done · {goalsMoving} in progress · {goals.length - goalsDone - goalsMoving} not started. Progress counts goals with a measurable target.
          </p>
        </Tile>

        {/* ---- Life ---- */}
        <Tile href="/more" title="Life · 24 countries">
          <p className="tabular font-mono text-2xl font-semibold">
            {visited}
            <span className="text-base text-muted-foreground">/24</span>
          </p>
          <p className="text-xs text-muted-foreground">countries visited · {planned} planned</p>
          <Bar value={visited / 24} className="mt-3" />
        </Tile>

        {/* ---- Portfolio ---- */}
        <Tile href="/portfolio" title={`Portfolio · ${focus.length}/${settings.max_active_assets} active`} className="md:col-span-2 lg:col-span-3">
          {focus.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active assets. Choose up to {settings.max_active_assets} to focus on.</p>
          ) : (
            <ul className="divide-y">
              {focus.map((f) => (
                <li key={f.asset_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                    <span className={cn("size-2 shrink-0 rounded-full", ATTENTION_STYLE.active.dot)} />
                    <span className="truncate">{f.name}</span>
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {f.missing_one_thing ? <span className="rounded border border-att-active/40 bg-att-active/10 px-1.5 py-0.5 text-xs font-medium text-att-active">No one thing for {f.current_quarter}</span> : f.one_thing}
                  </span>
                  <span className={cn("tabular shrink-0 font-mono text-xs", f.too_many_tasks ? "font-semibold text-att-active" : "text-muted-foreground")}>
                    {f.open_tasks_this_week ?? 0} open this week{f.too_many_tasks ? ` (over ${MAX_OPEN_TASKS_PER_ASSET_WEEK})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {missingOneThing > 0 && <p className="mt-2 text-xs text-att-active">{missingOneThing} active asset{missingOneThing === 1 ? " has" : "s have"} no one thing for {clock.quarter}.</p>}
        </Tile>
      </div>
    </div>
  );
}

function Tile({ href, title, className, children }: { href: string; title: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("group relative rounded-lg border p-4 transition-colors hover:bg-muted/30", className)}>
      <h2 className="mb-3 flex items-center justify-between gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        <Link href={href} className="after:absolute after:inset-0 after:content-['']">
          {title}
        </Link>
        <ArrowUpRight className="size-3.5 opacity-50 transition-opacity group-hover:opacity-100" />
      </h2>
      {children}
    </section>
  );
}

function Big({ label, value, sub, muted }: { label: string; value: string; sub?: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("tabular font-mono font-semibold", muted ? "text-base text-muted-foreground" : "text-xl")}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Bar({ value, className, dim }: { value: number; className?: string; dim?: boolean }) {
  const pct = Math.min(100, Math.max(0, value * 100));
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)}>
      {/* A sliver stays visible for tiny non-zero values (e.g. ₦27k of $24M). */}
      <div className={cn("h-full rounded-full bg-viz-signal", dim && "opacity-30")} style={{ width: value > 0 ? `max(${pct}%, 3px)` : 0 }} />
    </div>
  );
}
