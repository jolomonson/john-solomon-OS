"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarPlus, Check, ChevronDown, MoreHorizontal, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ATTENTION_STYLE } from "@/lib/attention";
import type { BacklogItem } from "@/lib/data/backlog";
import { addDays, type ISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { AssetSelect, type BoardAsset } from "../board-shared";
import { createBacklogItem, deleteBacklogItem, restoreBacklogItem, scheduleBacklogItem, updateBacklogItem } from "./actions";

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function BacklogView({ today, initialOpen, initialClosed, assets }: { today: ISODate; initialOpen: BacklogItem[]; initialClosed: BacklogItem[]; assets: BoardAsset[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [closed, setClosed] = useState(initialClosed);
  const [title, setTitle] = useState("");
  const [assetId, setAssetId] = useState("");
  const [search, setSearch] = useState("");
  const [byCompany, setByCompany] = useState(true);
  const [showClosed, setShowClosed] = useState(false);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const visible = open.filter((i) => {
    const q = search.trim().toLowerCase();
    return !q || i.title.toLowerCase().includes(q) || (i.asset_id && assetById.get(i.asset_id)?.name.toLowerCase().includes(q));
  });
  const groups = byCompany
    ? [
        ...assets.map((a) => ({ key: a.id, label: a.name, asset: a as BoardAsset | undefined, items: visible.filter((i) => i.asset_id === a.id) })),
        { key: "none", label: "No company", asset: undefined, items: visible.filter((i) => !i.asset_id || !assetById.has(i.asset_id)) },
      ].filter((g) => g.items.length)
    : [{ key: "all", label: "", asset: undefined, items: visible }];

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle("");
    const res = await createBacklogItem({ title: t, asset_id: assetId || null });
    if (res.ok) setOpen((prev) => [...prev, res.data]);
    else toast.error(res.error);
  }

  async function schedule(item: BacklogItem, date: ISODate) {
    setOpen((prev) => prev.filter((i) => i.id !== item.id));
    const res = await scheduleBacklogItem(item.id, date);
    if (!res.ok) {
      setOpen((prev) => [...prev, item]);
      return toast.error(res.error);
    }
    setClosed((prev) => [res.data.item, ...prev]);
    toast.success(`Added to ${date === today ? "today" : shortDay(date)}`, {
      action: { label: "Open day", onClick: () => router.push(`/today?date=${date}`) },
    });
  }

  async function close(item: BacklogItem, status: "done" | "dropped") {
    setOpen((prev) => prev.filter((i) => i.id !== item.id));
    const res = await updateBacklogItem(item.id, { status });
    if (!res.ok) {
      setOpen((prev) => [...prev, item]);
      return toast.error(res.error);
    }
    setClosed((prev) => [res.data, ...prev]);
    toast(status === "done" ? "Marked done" : "Dropped", {
      description: item.title,
      action: { label: "Undo", onClick: () => reopen(res.data) },
    });
  }

  async function reopen(item: BacklogItem) {
    const res = await updateBacklogItem(item.id, { status: "open" });
    if (!res.ok) return toast.error(res.error);
    setClosed((prev) => prev.filter((i) => i.id !== item.id));
    setOpen((prev) => [...prev.filter((i) => i.id !== item.id), res.data]);
  }

  async function patch(item: BacklogItem, changes: Partial<BacklogItem>) {
    setOpen((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...changes } : i)));
    const res = await updateBacklogItem(item.id, changes as Parameters<typeof updateBacklogItem>[1]);
    if (res.ok) setOpen((prev) => prev.map((i) => (i.id === item.id ? res.data : i)));
    else {
      setOpen((prev) => prev.map((i) => (i.id === item.id ? item : i)));
      toast.error(res.error);
    }
  }

  async function remove(item: BacklogItem) {
    setOpen((prev) => prev.filter((i) => i.id !== item.id));
    setClosed((prev) => prev.filter((i) => i.id !== item.id));
    const res = await deleteBacklogItem(item.id);
    if (!res.ok) return toast.error(res.error);
    const row = res.data ?? item;
    toast("Deleted", {
      description: row.title,
      duration: 5000,
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreBacklogItem(row);
          if (!back.ok) return toast.error(back.error);
          if (back.data.status === "open") setOpen((prev) => [...prev, back.data]);
          else setClosed((prev) => [back.data, ...prev]);
        },
      },
    });
  }

  return (
    <div className="grid gap-3">
      <form onSubmit={add} className="flex gap-1.5 rounded-lg border px-2 py-1.5">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add to backlog: an application, a proposal, something to read…" className="h-8 flex-1 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0" maxLength={500} aria-label="New backlog item" />
        <AssetSelect value={assetId} onChange={setAssetId} assets={assets} emptyLabel="No company" className="h-8 w-32 shrink-0 sm:w-44" aria-label="Company" />
        <Button type="submit" size="icon-sm" variant="ghost" disabled={!title.trim()} aria-label="Add">
          <Plus />
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search backlog" className="h-8 pl-7 text-sm" />
        </div>
        <button type="button" onClick={() => setByCompany((v) => !v)} className="h-8 rounded-md border px-2.5 text-xs">
          {byCompany ? "Grouped by company" : "One list"}
        </button>
        <span className="tabular font-mono text-xs text-muted-foreground">{open.length} open</span>
      </div>

      {open.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Nothing in the backlog. Add things you mean to do but haven&apos;t given a day, or{" "}
          <Link href="/more/import" className="underline">
            import column H of your sheet
          </Link>
          .
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          {groups.map((g) => (
            <div key={g.key}>
              {byCompany && (
                <h3 className="flex items-center gap-1.5 bg-muted/50 px-3 py-1 text-xs font-medium text-muted-foreground">
                  {g.asset && <span className={cn("size-1.5 rounded-full", ATTENTION_STYLE[g.asset.attention].dot)} />}
                  {g.label} <span className="tabular font-mono">({g.items.length})</span>
                </h3>
              )}
              <ul className="divide-y">
                {g.items.map((item) => (
                  <BacklogRow key={item.id} item={item} today={today} assets={assets} asset={item.asset_id ? assetById.get(item.asset_id) : undefined} hideAsset={byCompany} onSchedule={schedule} onClose={close} onPatch={patch} onRemove={remove} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {closed.length > 0 && (
        <section>
          <button type="button" onClick={() => setShowClosed((v) => !v)} className="flex items-center gap-1 text-xs text-muted-foreground" aria-expanded={showClosed}>
            <ChevronDown className={cn("size-3.5 transition-transform", !showClosed && "-rotate-90")} /> Recently scheduled, done or dropped ({closed.length})
          </button>
          {showClosed && (
            <ul className="mt-2 divide-y rounded-lg border text-sm text-muted-foreground">
              {closed.map((item) => (
                <li key={item.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className={cn("min-w-0 flex-1 truncate", item.status !== "scheduled" && "line-through")}>{item.title}</span>
                  <span className="shrink-0 text-xs">
                    {item.status === "scheduled" && item.scheduled_for ? (
                      <Link href={`/today?date=${item.scheduled_for}`} className="underline">
                        {shortDay(item.scheduled_for)}
                      </Link>
                    ) : (
                      item.status
                    )}
                  </span>
                  {item.status !== "scheduled" && (
                    <Button size="xs" variant="ghost" onClick={() => reopen(item)}>
                      Reopen
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function BacklogRow({
  item,
  today,
  assets,
  asset,
  hideAsset,
  onSchedule,
  onClose,
  onPatch,
  onRemove,
}: {
  item: BacklogItem;
  today: ISODate;
  assets: BoardAsset[];
  asset?: BoardAsset;
  hideAsset: boolean;
  onSchedule: (item: BacklogItem, date: ISODate) => void;
  onClose: (item: BacklogItem, status: "done" | "dropped") => void;
  onPatch: (item: BacklogItem, changes: Partial<BacklogItem>) => void;
  onRemove: (item: BacklogItem) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);

  return (
    <li className="flex items-start gap-2 px-3 py-2 text-sm">
      <div className="min-w-0 flex-1">
        {editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setEditing(false);
              if (draft.trim() && draft.trim() !== item.title) onPatch(item, { title: draft.trim() });
            }}
          >
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => setEditing(false)} autoFocus className="h-7 text-sm" />
          </form>
        ) : (
          <button type="button" onClick={() => (setDraft(item.title), setEditing(true))} className="block w-full text-left break-words">
            {item.title}
          </button>
        )}
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {!hideAsset && asset && (
            <span className="inline-flex items-center gap-1">
              <span className={cn("size-1.5 rounded-full", ATTENTION_STYLE[asset.attention].dot)} />
              {asset.name}
            </span>
          )}
          {item.priority === "high" && <span className="font-medium text-att-active">High</span>}
          {item.links.slice(0, 2).map((l) => (
            <a key={l} href={/^https?:\/\//.test(l) ? l : `https://${l}`} target="_blank" rel="noreferrer" className="max-w-56 truncate text-att-work hover:underline">
              {l.replace(/^https?:\/\//, "")}
            </a>
          ))}
          {item.source === "sheet_import" && <span>from sheet</span>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <Button size="xs" variant="secondary" onClick={() => onSchedule(item, today)} title="Put on today's board">
          <CalendarPlus /> Today
        </Button>
        <button type="button" onClick={() => onClose(item, "done")} className="rounded p-1 text-muted-foreground/70 hover:text-foreground" aria-label="Mark done" title="Done">
          <Check className="size-4" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="rounded p-1 text-muted-foreground/70 hover:text-foreground" aria-label="More actions">
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Put on a day</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => onSchedule(item, addDays(today, 1))}>Tomorrow</DropdownMenuItem>
            <div className="px-2 py-1">
              <input type="date" min={today} className="h-7 w-full rounded-md border bg-background px-2 text-xs" onChange={(e) => e.target.value && onSchedule(item, e.target.value)} aria-label="Pick a day" />
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Company</DropdownMenuLabel>
            <div className="px-2 py-1">
              <AssetSelect value={item.asset_id ?? ""} onChange={(v) => onPatch(item, { asset_id: v || null })} assets={assets} emptyLabel="No company" className="h-7 w-full text-xs" aria-label="Company" />
            </div>
            <DropdownMenuItem onSelect={() => onPatch(item, { priority: item.priority === "high" ? "medium" : "high" })}>{item.priority === "high" ? "Remove high priority" : "Mark high priority"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onClose(item, "dropped")}>
              <X /> Drop it
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => onRemove(item)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
