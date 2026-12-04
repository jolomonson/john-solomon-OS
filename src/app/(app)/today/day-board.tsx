"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  CalendarArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ATTENTION_STYLE } from "@/lib/attention";
import type { Task } from "@/lib/data/tasks";
import { addDays, type ISODate, type Quarter } from "@/lib/dates";
import { defaultTaskKind, type TaskKind } from "@/lib/rules";
import {
  CARRIED_STATUS,
  DONE_STATUS,
  MAX_TOP3,
  groupTasks,
  isOpen,
  kindForSection,
  matchesSearch,
  summarizeDay,
  type GroupBy,
} from "@/lib/tasks/day";
import { cn } from "@/lib/utils";
import { carryOver, createTask, deleteTask, restoreTask, updateTask, type ActionResult } from "./actions";
import { AssetSelect, STATUS_COLOR, type BoardAsset, type BoardStatus } from "./board-shared";
import { TaskSheet, type TaskFormValues } from "./task-sheet";
import { TodayTabs } from "./today-tabs";

export type { BoardAsset, BoardStatus };

export type DayHistory = { date: ISODate; signalDone: number; signalTotal: number; noiseDone: number; noiseTotal: number };

type Props = {
  date: ISODate;
  today: ISODate;
  dayNumber: number;
  daysLeft: number;
  quarter: Quarter | null;
  initialTasks: Task[];
  assets: BoardAsset[];
  statuses: BoardStatus[];
  focus: { id: string; name: string; oneThing: string | null; missing: boolean }[];
  yesterdayOpen: number;
  history: DayHistory[];
};

type Prefs = { groupBy: GroupBy; assetFilter: string; noiseOpen: boolean };
const PREFS_KEY = "today.prefs.v1";
const DEFAULT_PREFS: Prefs = { groupBy: "none", assetFilter: "", noiseOpen: false };


function formatDay(date: ISODate) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function shortDay(date: ISODate) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "narrow", day: "numeric", timeZone: "UTC" });
}

export function DayBoard(props: Props) {
  const { date, today, assets, statuses } = props;
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>(props.initialTasks);
  const [search, setSearch] = useState("");
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [editing, setEditing] = useState<{ task: Task | null; section: TaskKind } | null>(null);
  const [yesterdayOpen, setYesterdayOpen] = useState(props.yesterdayOpen);
  const [carrying, startCarry] = useTransition();

  // Remember filters per viewer; storage may be unavailable (private mode), so never depend on it.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from storage
      if (saved) setPrefs({ ...DEFAULT_PREFS, ...saved });
    } catch {}
  }, []);
  const updatePrefs = (p: Partial<Prefs>) =>
    setPrefs((prev) => {
      const next = { ...prev, ...p };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const statusByValue = useMemo(() => new Map(statuses.map((s) => [s.value, s])), [statuses]);

  const visible = tasks.filter(
    (t) => (!prefs.assetFilter || (prefs.assetFilter === "none" ? !t.asset_id : t.asset_id === prefs.assetFilter)) && matchesSearch(t, search, t.asset_id ? assetById.get(t.asset_id)?.name : undefined),
  );
  const summary = summarizeDay(tasks);
  const top3Count = tasks.filter((t) => t.is_top3).length;

  // ---- mutations (optimistic, reconciled with the server row) ----------------
  const replace = (id: string, row: Task | null) => setTasks((prev) => (row ? prev.map((t) => (t.id === id ? row : t)) : prev.filter((t) => t.id !== id)));

  function fail(res: { ok: false; error: string }) {
    toast.error(res.error);
  }

  async function add(section: TaskKind, title: string, assetId: string | null) {
    const asset = assetId ? assetById.get(assetId) : undefined;
    const kindFields = kindForSection(section, asset?.attention);
    const tempId = `tmp-${crypto.randomUUID()}`;
    const optimistic: Task = {
      ...emptyTask(date),
      id: tempId,
      title,
      asset_id: assetId,
      kind: kindFields.kind ?? defaultTaskKind(asset?.attention),
      kind_overridden: !!kindFields.kind_overridden,
    };
    setTasks((prev) => [...prev, optimistic]);
    const res = await createTask({ title, task_date: date, asset_id: assetId, ...kindFields });
    if (res.ok) replace(tempId, res.data);
    else {
      replace(tempId, null);
      fail(res);
    }
  }

  async function patch(task: Task, changes: Partial<Task>, optimistic: Partial<Task> = changes) {
    if (task.id.startsWith("tmp-")) return;
    replace(task.id, { ...task, ...optimistic });
    const res = await updateTask(task.id, changes as Parameters<typeof updateTask>[1]);
    if (res.ok) {
      // Moved to another day: drop it from this board.
      if (res.data.task_date !== date) replace(task.id, null);
      else replace(task.id, res.data);
    } else {
      replace(task.id, task);
      fail(res);
    }
  }

  async function remove(task: Task) {
    if (task.id.startsWith("tmp-")) return;
    replace(task.id, null);
    const res = await deleteTask(task.id);
    if (!res.ok) {
      setTasks((prev) => [...prev, task]);
      return fail(res);
    }
    const deleted = res.data ?? task;
    toast("Task deleted", {
      description: deleted.title,
      duration: 5000,
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreTask(deleted);
          if (back.ok) setTasks((prev) => [...prev.filter((t) => t.id !== back.data.id), back.data]);
          else fail(back);
        },
      },
    });
  }

  function carry(from: ISODate, to: ISODate, ids?: string[]) {
    startCarry(async () => {
      const res: ActionResult<{ created: Task[]; carried: string[] }> = await carryOver(from, to, ids);
      if (!res.ok) return fail(res);
      const { created, carried } = res.data;
      if (!created.length) return void toast("Nothing open to carry");
      setTasks((prev) => [...prev.map((t) => (carried.includes(t.id) ? { ...t, status: CARRIED_STATUS } : t)), ...(to === date ? created : [])]);
      if (from === addDays(date, -1)) setYesterdayOpen(0);
      toast.success(`Carried ${created.length} task${created.length === 1 ? "" : "s"} to ${to === date ? "today" : shortDay(to)}`);
    });
  }

  async function saveSheet(values: TaskFormValues) {
    const kind = values.kindMode === "auto" ? { kind_overridden: false } : { kind: values.kindMode, kind_overridden: true };
    const fields = {
      title: values.title,
      task_date: values.task_date,
      asset_id: values.asset_id || null,
      status: values.status,
      status_note: values.status_note || null,
      priority: values.priority,
      is_top3: values.is_top3,
      links: values.links,
      notes: values.notes || null,
    };
    const target = editing?.task;
    if (target) {
      const res = await updateTask(target.id, { ...fields, ...kind });
      if (!res.ok) return fail(res), false;
      replace(target.id, res.data.task_date === date ? res.data : null);
      if (res.data.task_date !== date) toast.success(`Moved to ${shortDay(res.data.task_date)}`);
    } else {
      const res = await createTask({ ...fields, ...(values.kindMode === "auto" ? {} : kind) });
      if (!res.ok) return fail(res), false;
      if (res.data.task_date === date) setTasks((prev) => [...prev, res.data]);
      else toast.success(`Added to ${shortDay(res.data.task_date)}`);
    }
    return true;
  }

  const rowActions: RowActions = {
    toggleDone: (t) => patch(t, { status: t.status === DONE_STATUS ? "todo" : DONE_STATUS }),
    setStatus: (t, status) => patch(t, { status }),
    toggleTop3: (t) => {
      if (!t.is_top3 && top3Count >= MAX_TOP3) return void toast.error(`You already have ${MAX_TOP3} top tasks today. Unstar one first.`);
      patch(t, { is_top3: !t.is_top3 });
    },
    flipKind: (t) => patch(t, { kind: t.kind === "signal" ? "noise" : "signal", kind_overridden: true }),
    edit: (t) => setEditing({ task: t, section: t.kind as TaskKind }),
    carryTomorrow: (t) => carry(date, addDays(date, 1), [t.id]),
    remove,
  };

  const groupCtx = { assets, statuses };
  const signalTasks = visible.filter((t) => t.kind === "signal");
  const noiseTasks = visible.filter((t) => t.kind === "noise");
  const isToday = date === today;

  return (
    <div className="mx-auto max-w-6xl">
      {/* ---- header: date navigation + countdown ---- */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">Signal vs Noise</h1>
          <p className="text-sm text-muted-foreground">
            {formatDay(date)}
            {props.quarter && ` · ${props.quarter}`} ·{" "}
            <span className="tabular font-mono">
              Day {props.dayNumber} · {props.daysLeft} days left
            </span>
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" asChild aria-label="Previous day">
            <Link href={`/today?date=${addDays(date, -1)}`} scroll={false}>
              <ChevronLeft />
            </Link>
          </Button>
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && router.push(`/today?date=${e.target.value}`, { scroll: false })}
            className="h-7 rounded-md border bg-background px-2 text-xs tabular"
            aria-label="Pick a day"
          />
          <Button variant="outline" size="icon-sm" asChild aria-label="Next day">
            <Link href={`/today?date=${addDays(date, 1)}`} scroll={false}>
              <ChevronRight />
            </Link>
          </Button>
          {!isToday && (
            <Button variant="outline" size="sm" asChild>
              <Link href="/today">Today</Link>
            </Button>
          )}
        </div>
      </div>

      <TodayTabs current="board" date={isToday ? undefined : date} />

      {/* ---- progress ---- */}
      <ProgressPanel summary={summary} history={props.history} date={date} />

      {/* ---- one thing per active asset ---- */}
      {props.focus.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">{props.quarter ?? "Quarter"} one thing:</span>
          {props.focus.map((f) => (
            <span
              key={f.id}
              title={f.oneThing ?? `No one thing for ${props.quarter}`}
              className={cn(
                "inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5",
                f.missing ? "border-att-active/40 bg-att-active/10 text-att-active" : "text-foreground",
              )}
            >
              <span className={cn("size-1.5 rounded-full", ATTENTION_STYLE.active.dot)} />
              <span className="truncate">{f.name}</span>
              {f.missing ? <span className="font-medium">· missing</span> : <span className="truncate text-muted-foreground">· {f.oneThing}</span>}
            </span>
          ))}
        </div>
      )}

      {/* ---- carry-over banner ---- */}
      {yesterdayOpen > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
          <CalendarArrowUp className="size-4 text-muted-foreground" />
          <span>
            {yesterdayOpen} unfinished task{yesterdayOpen === 1 ? "" : "s"} from {shortDay(addDays(date, -1))}
          </span>
          <Button size="xs" variant="secondary" className="ml-auto" disabled={carrying} onClick={() => carry(addDays(date, -1), date)}>
            Carry over
          </Button>
        </div>
      )}

      {/* ---- toolbar ---- */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks, notes, links" className="h-8 pl-7 text-sm" />
        </div>
        <AssetSelect
          value={prefs.assetFilter}
          onChange={(v) => updatePrefs({ assetFilter: v })}
          assets={assets}
          emptyLabel="All assets"
          includeNone
          className="h-8 w-40"
          aria-label="Filter by asset"
        />
        <div className="flex h-8 items-center rounded-md border p-0.5 text-xs" role="group" aria-label="Group by">
          {(["none", "asset", "status"] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => updatePrefs({ groupBy: g })}
              className={cn("rounded px-2 py-1 capitalize", prefs.groupBy === g ? "bg-muted font-medium" : "text-muted-foreground")}
            >
              {g === "none" ? "No groups" : `By ${g}`}
            </button>
          ))}
        </div>
        <Button size="sm" variant="outline" onClick={() => setEditing({ task: null, section: "signal" })}>
          <Plus /> Task with details
        </Button>
      </div>

      {/* ---- the two columns, like the sheet ---- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          kind="signal"
          title="Signal"
          tasks={signalTasks}
          total={summary.signal}
          groupBy={prefs.groupBy}
          groupCtx={groupCtx}
          assets={assets}
          assetById={assetById}
          statusByValue={statusByValue}
          statuses={statuses}
          actions={rowActions}
          onAdd={add}
          defaultAssetId={prefs.assetFilter && prefs.assetFilter !== "none" ? prefs.assetFilter : ""}
        />
        <Section
          kind="noise"
          title="Noise"
          tasks={noiseTasks}
          total={summary.noise}
          groupBy={prefs.groupBy}
          groupCtx={groupCtx}
          assets={assets}
          assetById={assetById}
          statusByValue={statusByValue}
          statuses={statuses}
          actions={rowActions}
          onAdd={add}
          collapsible
          open={prefs.noiseOpen || !!search}
          onToggle={() => updatePrefs({ noiseOpen: !prefs.noiseOpen })}
          defaultAssetId={prefs.assetFilter && prefs.assetFilter !== "none" ? prefs.assetFilter : ""}
        />
      </div>

      <TaskSheet
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        task={editing?.task ?? null}
        defaults={{ task_date: date, kindMode: editing?.task ? undefined : "auto" }}
        assets={assets}
        statuses={statuses}
        onSubmit={saveSheet}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

type RowActions = {
  toggleDone: (t: Task) => void;
  setStatus: (t: Task, status: string) => void;
  toggleTop3: (t: Task) => void;
  flipKind: (t: Task) => void;
  edit: (t: Task) => void;
  carryTomorrow: (t: Task) => void;
  remove: (t: Task) => void;
};

function Section(props: {
  kind: TaskKind;
  title: string;
  tasks: Task[];
  total: { total: number; done: number };
  groupBy: GroupBy;
  groupCtx: Parameters<typeof groupTasks>[2];
  assets: BoardAsset[];
  assetById: Map<string, BoardAsset>;
  statusByValue: Map<string, BoardStatus>;
  statuses: BoardStatus[];
  actions: RowActions;
  onAdd: (section: TaskKind, title: string, assetId: string | null) => void;
  defaultAssetId: string;
  collapsible?: boolean;
  open?: boolean;
  onToggle?: () => void;
}) {
  const { kind, collapsible, open = true } = props;
  const groups = groupTasks(props.tasks, props.groupBy, props.groupCtx);
  const noise = kind === "noise";

  return (
    <section className={cn("min-w-0 rounded-lg border", noise && "bg-muted/30")}>
      <header className="flex items-center gap-2 border-b px-3 py-2">
        {collapsible ? (
          <button type="button" onClick={props.onToggle} className="flex items-center gap-1.5 text-sm font-semibold" aria-expanded={open}>
            <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} />
            {props.title} ({props.total.total})
          </button>
        ) : (
          <h2 className="text-sm font-semibold">{props.title}</h2>
        )}
        <span className="tabular ml-auto font-mono text-xs text-muted-foreground">
          {props.total.done}/{props.total.total} done
        </span>
      </header>
      {open && (
        <>
          <QuickAdd kind={kind} assets={props.assets} onAdd={props.onAdd} defaultAssetId={props.defaultAssetId} />
          {props.tasks.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {noise ? "No noise logged. Nice." : "No signal yet. What moves the needle today?"}
            </p>
          ) : (
            groups.map((g) => (
              <div key={g.key}>
                {props.groupBy !== "none" && (
                  <h3 className="flex items-center gap-1.5 bg-muted/50 px-3 py-1 text-xs font-medium text-muted-foreground">
                    {props.groupBy === "asset" && props.assetById.get(g.key) && (
                      <span className={cn("size-1.5 rounded-full", ATTENTION_STYLE[props.assetById.get(g.key)!.attention].dot)} />
                    )}
                    {g.label} <span className="tabular font-mono">({g.tasks.length})</span>
                  </h3>
                )}
                <ul className="divide-y">
                  {g.tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      asset={t.asset_id ? props.assetById.get(t.asset_id) : undefined}
                      status={props.statusByValue.get(t.status)}
                      statuses={props.statuses}
                      muted={noise}
                      hideAsset={props.groupBy === "asset"}
                      actions={props.actions}
                    />
                  ))}
                </ul>
              </div>
            ))
          )}
        </>
      )}
    </section>
  );
}

function QuickAdd({ kind, assets, onAdd, defaultAssetId }: { kind: TaskKind; assets: BoardAsset[]; onAdd: (section: TaskKind, title: string, assetId: string | null) => void; defaultAssetId: string }) {
  const [title, setTitle] = useState("");
  const [assetId, setAssetId] = useState(defaultAssetId);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follow the board's asset filter
    setAssetId(defaultAssetId);
  }, [defaultAssetId]);

  return (
    <form
      className="flex gap-1.5 border-b px-2 py-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const t = title.trim();
        if (!t) return;
        onAdd(kind, t, assetId || null);
        setTitle(""); // keep the asset: you usually add several for the same company
      }}
    >
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={kind === "signal" ? "Add signal…" : "Add noise…"}
        className="h-8 flex-1 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0"
        aria-label={`Add ${kind} task`}
        maxLength={500}
      />
      <AssetSelect value={assetId} onChange={setAssetId} assets={assets} emptyLabel="No asset" className="h-8 w-32 shrink-0 sm:w-40" aria-label="Asset" />
      <Button type="submit" size="icon-sm" variant="ghost" aria-label="Add" disabled={!title.trim()}>
        <Plus />
      </Button>
    </form>
  );
}

function TaskRow({
  task,
  asset,
  status,
  statuses,
  muted,
  hideAsset,
  actions,
}: {
  task: Task;
  asset?: BoardAsset;
  status?: BoardStatus;
  statuses: BoardStatus[];
  muted: boolean;
  hideAsset: boolean;
  actions: RowActions;
}) {
  const done = task.status === DONE_STATUS;
  const carried = task.status === CARRIED_STATUS;
  const pending = task.id.startsWith("tmp-");

  return (
    <li className={cn("group flex items-start gap-2 px-2 py-1.5 text-sm", pending && "opacity-60", (muted || carried) && "text-muted-foreground")}>
      <button
        type="button"
        onClick={() => actions.toggleDone(task)}
        disabled={pending || carried}
        className="mt-0.5 shrink-0 rounded-full text-muted-foreground hover:text-foreground disabled:opacity-50"
        aria-label={done ? "Mark not done" : "Mark done"}
      >
        {done ? <CircleCheck className="size-4.5 text-emerald-600 dark:text-emerald-400" /> : <Circle className="size-4.5" />}
      </button>

      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => actions.edit(task)} disabled={pending} className={cn("block w-full text-left break-words", done && "text-muted-foreground line-through", carried && "line-through")}>
          {task.title}
        </button>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
          {!hideAsset && asset && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <span className={cn("size-1.5 rounded-full", ATTENTION_STYLE[asset.attention].dot)} />
              {asset.name}
            </span>
          )}
          {task.priority === "high" && <span className="font-medium text-att-active">High</span>}
          {task.status_note && <span className="truncate text-muted-foreground italic">{task.status_note}</span>}
          {task.links.slice(0, 2).map((l) => (
            <a key={l} href={/^https?:\/\//.test(l) ? l : `https://${l}`} target="_blank" rel="noreferrer" className="max-w-48 truncate text-att-work underline-offset-2 hover:underline">
              {l.replace(/^https?:\/\//, "")}
            </a>
          ))}
          {task.carried_from && <span className="text-muted-foreground">↻ carried in</span>}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={pending}>
            <button type="button" className={cn("rounded px-1.5 py-0.5 text-xs whitespace-nowrap", STATUS_COLOR[status?.color ?? "slate"] ?? STATUS_COLOR.slate)}>
              {status?.label ?? task.status}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Status</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={task.status} onValueChange={(v) => actions.setStatus(task, v)}>
              {statuses.map((s) => (
                <DropdownMenuRadioItem key={s.value} value={s.value}>
                  {s.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={() => actions.toggleTop3(task)}
          disabled={pending}
          className={cn("rounded p-1", task.is_top3 ? "text-amber-500" : "text-muted-foreground/40 hover:text-muted-foreground")}
          aria-label={task.is_top3 ? "Remove from top 3" : "Add to top 3"}
          aria-pressed={task.is_top3}
        >
          <Star className={cn("size-3.5", task.is_top3 && "fill-current")} />
        </button>

        <button
          type="button"
          onClick={() => actions.flipKind(task)}
          disabled={pending}
          className="rounded p-1 text-muted-foreground/60 hover:text-foreground"
          aria-label={task.kind === "signal" ? "Move to noise" : "Move to signal"}
          title={task.kind === "signal" ? "Move to noise" : "Move to signal"}
        >
          <ArrowRightLeft className="size-3.5" />
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={pending}>
            <button type="button" className="rounded p-1 text-muted-foreground/60 hover:text-foreground" aria-label="More actions">
              <MoreHorizontal className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => actions.edit(task)}>
              <Pencil /> Edit
            </DropdownMenuItem>
            {isOpen(task.status) && (
              <DropdownMenuItem onSelect={() => actions.carryTomorrow(task)}>
                <CalendarArrowUp /> Carry to tomorrow
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(task)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

function ProgressPanel({ summary, history, date }: { summary: ReturnType<typeof summarizeDay>; history: DayHistory[]; date: ISODate }) {
  // The last bar is the day on screen: use the live (optimistic) numbers for it.
  const bars = history.map((h) => (h.date === date ? { ...h, signalDone: summary.signal.done, signalTotal: summary.signal.total, noiseDone: summary.noise.done, noiseTotal: summary.noise.total } : h));
  const max = Math.max(1, ...bars.map((b) => b.signalTotal + b.noiseTotal));

  return (
    <div className="mb-3 grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto]">
      <div className="grid grid-cols-3 gap-3">
        <Meter label="Signal" done={summary.signal.done} total={summary.signal.total} tone="signal" />
        <Meter label="Noise" done={summary.noise.done} total={summary.noise.total} tone="noise" />
        <Meter label="Top 3" done={summary.top3.done} total={MAX_TOP3} tone="top" />
      </div>
      <div className="flex items-end gap-1" aria-label="Last 14 days: signal and noise done">
        {bars.map((b) => {
          const sH = (b.signalDone / max) * 40;
          const nH = (b.noiseDone / max) * 40;
          const openH = ((b.signalTotal + b.noiseTotal - b.signalDone - b.noiseDone) / max) * 40;
          return (
            <Link
              key={b.date}
              href={`/today?date=${b.date}`}
              scroll={false}
              title={`${b.date}: signal ${b.signalDone}/${b.signalTotal}, noise ${b.noiseDone}/${b.noiseTotal}`}
              className={cn("flex w-3 flex-col items-center gap-0.5 sm:w-3.5", b.date === date && "font-semibold")}
            >
              <span className="flex h-10 w-full flex-col-reverse overflow-hidden rounded-sm bg-muted">
                <span className="w-full bg-viz-signal" style={{ height: sH }} />
                <span className="w-full bg-viz-noise" style={{ height: nH }} />
                <span className="w-full border-t border-dashed border-muted-foreground/40" style={{ height: openH }} />
              </span>
              <span className={cn("text-[9px] leading-none text-muted-foreground", b.date === date && "text-foreground")}>{shortDay(b.date).split(" ")[0]}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function Meter({ label, done, total, tone }: { label: string; done: number; total: number; tone: "signal" | "noise" | "top" }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="tabular font-mono text-sm font-semibold">
          {done}/{total}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-all", tone === "signal" ? "bg-viz-signal" : tone === "noise" ? "bg-viz-noise" : "bg-amber-500")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function emptyTask(date: ISODate): Task {
  const now = new Date().toISOString();
  return {
    id: "",
    user_id: "",
    title: "",
    task_date: date,
    kind: "signal",
    kind_overridden: false,
    asset_id: null,
    project_id: null,
    status: "todo",
    status_note: null,
    priority: "medium",
    is_top3: false,
    links: [],
    carried_from: null,
    done_at: null,
    notes: null,
    source: "app",
    import_key: null,
    created_at: now,
    updated_at: now,
  };
}
