"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { parseSignalSheet, type MatchAsset } from "@/lib/import/signal-sheet";
import { importSheet } from "./actions";

const STATUS_LABEL: Record<string, string> = { done: "Done", in_progress: "Started", partial: "Partial", blocked: "Blocked", carried: "Carried", todo: "—" };

export function ImportView({ assets }: { assets: MatchAsset[] }) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [done, setDone] = useState<{ tasks: number; backlog: number } | null>(null);
  const [pending, start] = useTransition();
  const assetName = useMemo(() => new Map(assets.map((a) => [a.id, a.name])), [assets]);

  const parsed = useMemo(() => (file ? parseSignalSheet(file.text, assets) : null), [file, assets]);
  const stats = parsed && {
    signal: parsed.tasks.filter((t) => t.column === "signal").length,
    noise: parsed.tasks.filter((t) => t.column === "noise").length,
    done: parsed.tasks.filter((t) => t.status === "done").length,
    matched: parsed.tasks.filter((t) => t.asset_id).length,
  };

  async function pick(f: File | undefined) {
    setDone(null);
    if (!f) return setFile(null);
    if (f.size > 5 * 1024 * 1024) return void toast.error("That file is too big (5 MB max)");
    setFile({ name: f.name, text: await f.text() });
  }

  function run() {
    if (!file) return;
    start(async () => {
      const res = await importSheet(file.text, updateExisting);
      if (!res.ok) return void toast.error(res.error);
      setDone({ tasks: res.data.tasks, backlog: res.data.backlog });
      toast.success(`Imported ${res.data.tasks} tasks and ${res.data.backlog} backlog items`);
    });
  }

  return (
    <div className="grid gap-4">
      <ol className="list-decimal space-y-1 rounded-lg border p-4 pl-8 text-sm text-muted-foreground">
        <li>
          Open your <span className="text-foreground">Signal vs Noise (2026)</span> sheet and click the <span className="text-foreground">Signal/Noise</span> tab.
        </li>
        <li>
          <span className="text-foreground">File → Download → Comma-separated values (.csv)</span>. That downloads just this tab.
        </li>
        <li>Choose that file below, check the preview, then import.</li>
      </ol>

      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm hover:bg-muted/40">
        <FileUp className="size-6 text-muted-foreground" />
        <span>{file ? file.name : "Choose the .csv file"}</span>
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>

      {parsed && stats && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Days" value={parsed.days.length} sub={parsed.days.length ? `${parsed.days[0]} → ${parsed.days.at(-1)}` : undefined} />
            <Stat label="Signal tasks" value={stats.signal} />
            <Stat label="Noise tasks" value={stats.noise} />
            <Stat label="Marked done" value={stats.done} />
            <Stat label="Backlog items" value={parsed.backlog.length} sub="from column H" />
          </div>
          <p className="text-xs text-muted-foreground">
            {stats.matched} of {parsed.tasks.length} tasks were matched to a company from their text. The rest import without one; you can set it later.
          </p>

          {parsed.warnings.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-att-maintenance/40 bg-att-maintenance/10 p-3 text-sm">
              {parsed.warnings.slice(0, 8).map((w) => (
                <li key={w}>{w}</li>
              ))}
              {parsed.warnings.length > 8 && <li>…and {parsed.warnings.length - 8} more.</li>}
            </ul>
          )}

          {parsed.tasks.length > 0 && (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Column</th>
                    <th className="px-3 py-2 font-medium">Task</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Company</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.tasks.slice(-12).map((t) => (
                    <tr key={t.import_key} className="border-b last:border-0">
                      <td className="tabular px-3 py-1.5 font-mono text-xs whitespace-nowrap">{t.task_date}</td>
                      <td className="px-3 py-1.5 text-xs capitalize">{t.column}</td>
                      <td className="px-3 py-1.5">{t.title}</td>
                      <td className="px-3 py-1.5 text-xs">{STATUS_LABEL[t.status] ?? t.status}</td>
                      <td className="px-3 py-1.5 text-xs text-muted-foreground">{t.asset_id ? assetName.get(t.asset_id) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">Showing the last 12 of {parsed.tasks.length} tasks.</p>
            </div>
          )}

          <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>
              Update tasks imported before
              <span className="block text-xs text-muted-foreground">
                On: rows from an earlier import take the sheet&apos;s current text and status. Off: only new rows are added.
              </span>
            </span>
            <Switch checked={updateExisting} onCheckedChange={setUpdateExisting} />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={run} disabled={pending || (!parsed.tasks.length && !parsed.backlog.length)}>
              {pending ? "Importing…" : `Import ${parsed.tasks.length} tasks and ${parsed.backlog.length} backlog items`}
            </Button>
            {done && (
              <span className="text-sm">
                Done. See{" "}
                <Link href="/today/insights?range=all" className="underline">
                  Insights
                </Link>
                ,{" "}
                <Link href="/today" className="underline">
                  the board
                </Link>{" "}
                or{" "}
                <Link href="/today/backlog" className="underline">
                  the backlog
                </Link>
                .
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular font-mono text-lg font-semibold">{value}</p>
      {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
