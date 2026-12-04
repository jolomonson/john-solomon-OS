"use client";

import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent";
import { ATTENTION_STYLE } from "@/lib/attention";
import type { Insights } from "@/lib/tasks/insights";
import { cn } from "@/lib/utils";

export type RangeKey = "7" | "30" | "90" | "all";
const RANGE_LABEL: Record<RangeKey, string> = { "7": "7 days", "30": "30 days", "90": "90 days", all: "Since 16 Oct" };

type AssetLite = { id: string; name: string; attention: string };

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");
const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function InsightsView({ range, insights, assets }: { range: RangeKey; insights: Insights; assets: AssetLite[] }) {
  const [showTable, setShowTable] = useState(false);
  const { totals, days } = insights;
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const empty = totals.signalTotal + totals.noiseTotal === 0;

  const chartDays = days.map((d) => ({ ...d, label: dayLabel(d.date), rate7: d.signalRate7 === null ? null : Math.round(d.signalRate7 * 100) }));

  // Top 8 assets by work done; the rest fold into "Other" (no 9th colour, no endless list).
  const ranked = insights.byAsset;
  const top = ranked.slice(0, 8);
  const rest = ranked.slice(8);
  const assetRows = [
    ...top.map((r) => ({ key: r.assetId ?? "none", name: r.assetId ? (assetById.get(r.assetId)?.name ?? "Unknown") : "No asset", attention: r.assetId ? assetById.get(r.assetId)?.attention : undefined, ...r })),
    ...(rest.length
      ? [
          {
            key: "other",
            name: `Other (${rest.length})`,
            attention: undefined,
            assetId: null,
            signalDone: rest.reduce((s, r) => s + r.signalDone, 0),
            signalTotal: rest.reduce((s, r) => s + r.signalTotal, 0),
            noiseDone: rest.reduce((s, r) => s + r.noiseDone, 0),
            noiseTotal: rest.reduce((s, r) => s + r.noiseTotal, 0),
          },
        ]
      : []),
  ];
  const assetMax = Math.max(1, ...assetRows.map((r) => r.signalDone + r.noiseDone));

  return (
    <div className="grid gap-4">
      {/* Filters: one row above the charts. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border p-0.5 text-xs" role="group" aria-label="Time range">
          {(Object.keys(RANGE_LABEL) as RangeKey[]).map((r) => (
            <Link key={r} href={`/today/insights?range=${r}`} scroll={false} className={cn("rounded px-2.5 py-1", r === range ? "bg-muted font-medium" : "text-muted-foreground")}>
              {RANGE_LABEL[r]}
            </Link>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {dayLabel(days[0].date)} – {dayLabel(days.at(-1)!.date)} · {totals.activeDays} of {days.length} days logged
        </span>
      </div>

      {/* Headline numbers. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Signal streak" value={`${insights.streak} day${insights.streak === 1 ? "" : "s"}`} sub={`Best ${insights.bestStreak}`} />
        <Tile label="Signal done" value={pct(totals.signalDone, totals.signalTotal)} sub={`${totals.signalDone} of ${totals.signalTotal}`} />
        <Tile label="Noise done" value={pct(totals.noiseDone, totals.noiseTotal)} sub={`${totals.noiseDone} of ${totals.noiseTotal}`} />
        <Tile label="Signal share of work" value={pct(totals.signalDone, totals.signalDone + totals.noiseDone)} sub="of everything finished" />
        <Tile label="Top 3 hit rate" value={pct(totals.top3Done, totals.top3Total)} sub={`${totals.top3Done} of ${totals.top3Total} starred`} />
        <Tile label="Carried forward" value={String(totals.carried)} sub="rolled to a later day" />
      </div>

      {empty ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nothing logged in this range yet. Add today&apos;s signal and noise on the <Link href="/today" className="underline">Board</Link>, and the charts fill in from there.
        </p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Done per day" subtitle="Tasks finished, signal vs noise" legend>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartDays} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} barCategoryGap="20%">
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} interval="preserveStartEnd" minTickGap={16} stroke="var(--muted-foreground)" />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
                  <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={DayTooltip} />
                  <Bar dataKey="signalDone" name="Signal" stackId="done" fill="var(--viz-signal)" stroke="var(--background)" strokeWidth={2} />
                  <Bar dataKey="noiseDone" name="Noise" stackId="done" fill="var(--viz-noise)" stroke="var(--background)" strokeWidth={2} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Signal completion" subtitle="Share of planned signal done, rolling 7 days">
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={chartDays} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} interval="preserveStartEnd" minTickGap={16} stroke="var(--muted-foreground)" />
                  <YAxis domain={[0, 100]} ticks={[0, 50, 100]} unit="%" tickLine={false} axisLine={false} fontSize={11} stroke="var(--muted-foreground)" />
                  <Tooltip cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} content={RateTooltip} />
                  <Line type="monotone" dataKey="rate7" name="Signal done (7-day)" stroke="var(--viz-signal)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--background)" }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <ChartCard title="Where the work went" subtitle="Tasks finished per asset, signal vs noise" legend>
            <ul className="grid gap-2">
              {assetRows.map((r) => {
                const done = r.signalDone + r.noiseDone;
                return (
                  <li key={r.key} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      {r.attention && r.attention in ATTENTION_STYLE && <span className={cn("size-1.5 shrink-0 rounded-full", ATTENTION_STYLE[r.attention as keyof typeof ATTENTION_STYLE].dot)} />}
                      <span className="truncate">{r.name}</span>
                    </span>
                    <span className="flex h-3 gap-0.5" title={`${r.name}: signal ${r.signalDone}/${r.signalTotal}, noise ${r.noiseDone}/${r.noiseTotal}`}>
                      {r.signalDone > 0 && <span className="h-full rounded-l-sm bg-viz-signal" style={{ width: `${(r.signalDone / assetMax) * 100}%` }} />}
                      {r.noiseDone > 0 && <span className={cn("h-full bg-viz-noise", r.signalDone === 0 && "rounded-l-sm", "rounded-r-sm")} style={{ width: `${(r.noiseDone / assetMax) * 100}%` }} />}
                      {done === 0 && <span className="h-full w-1 rounded-sm bg-muted" />}
                    </span>
                    <span className="tabular w-20 text-right font-mono text-xs text-muted-foreground">
                      {r.signalDone}+{r.noiseDone} / {r.signalTotal + r.noiseTotal}
                    </span>
                  </li>
                );
              })}
            </ul>
          </ChartCard>

          <div>
            <button type="button" onClick={() => setShowTable((s) => !s)} className="text-xs text-muted-foreground underline underline-offset-2">
              {showTable ? "Hide" : "Show"} the numbers as a table
            </button>
            {showTable && (
              <div className="mt-2 overflow-x-auto rounded-lg border">
                <table className="tabular w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-3 py-2 font-medium">Day</th>
                      <th className="px-3 py-2 text-right font-medium">Signal</th>
                      <th className="px-3 py-2 text-right font-medium">Noise</th>
                      <th className="px-3 py-2 text-right font-medium">Top 3</th>
                      <th className="px-3 py-2 text-right font-medium">7-day signal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...days].reverse().map((d) => (
                      <tr key={d.date} className="border-b last:border-0">
                        <td className="px-3 py-1.5">
                          <Link href={`/today?date=${d.date}`} className="hover:underline">
                            {dayLabel(d.date)}
                          </Link>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-xs">{d.signalDone}/{d.signalTotal}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-xs">{d.noiseDone}/{d.noiseTotal}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-xs">{d.top3Done}/{d.top3Total}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-xs">{d.signalRate7 === null ? "—" : `${Math.round(d.signalRate7 * 100)}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular mt-0.5 font-mono text-lg font-semibold">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function ChartCard({ title, subtitle, legend, children }: { title: string; subtitle: string; legend?: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border p-3">
      <header className="mb-2 flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="mr-auto">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
        {legend && (
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-viz-signal" /> Signal
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm bg-viz-noise" /> Noise
            </span>
          </div>
        )}
      </header>
      {children}
    </section>
  );
}

type DayDatum = { label: string; signalDone: number; signalTotal: number; noiseDone: number; noiseTotal: number };

function DayTooltip({ active, payload }: TooltipContentProps<ValueType, NameType>) {
  const d = payload?.[0]?.payload as DayDatum | undefined;
  if (!active || !d) return null;
  return (
    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-sm">
      <p className="mb-1 font-medium">{d.label}</p>
      <p className="flex items-center gap-1.5">
        <span className="size-2 rounded-sm bg-viz-signal" /> Signal {d.signalDone}/{d.signalTotal}
      </p>
      <p className="flex items-center gap-1.5">
        <span className="size-2 rounded-sm bg-viz-noise" /> Noise {d.noiseDone}/{d.noiseTotal}
      </p>
    </div>
  );
}

function RateTooltip({ active, payload }: TooltipContentProps<ValueType, NameType>) {
  const d = payload?.[0]?.payload as (DayDatum & { rate7: number | null }) | undefined;
  if (!active || !d) return null;
  return (
    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-sm">
      <p className="mb-1 font-medium">{d.label}</p>
      <p>7-day signal done: {d.rate7 === null ? "—" : `${d.rate7}%`}</p>
      <p className="text-muted-foreground">
        That day: {d.signalDone}/{d.signalTotal}
      </p>
    </div>
  );
}
