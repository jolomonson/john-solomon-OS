import { taskSchema, taskUpdateSchema } from "@/lib/schemas/portfolio";
import type { ISODate } from "@/lib/dates";
import { CARRIED_STATUS, carryCandidates } from "@/lib/tasks/day";
import { toDataError } from "./errors";
import { createRepo, type Db, type Row } from "./repo";

export type Task = Row<"tasks">;

const base = createRepo("tasks", {
  create: taskSchema,
  update: taskUpdateSchema,
  defaultOrder: [{ column: "task_date", ascending: false }, { column: "is_top3", ascending: false }, { column: "created_at" }],
  searchColumns: ["title", "status_note", "notes"],
});

/**
 * Data access for public.tasks — one row per line of the Signal vs Noise sheet.
 * kind defaults from the asset in the DB (tasks_before_write). To override,
 * update `kind` (the trigger marks it overridden); to reset, set kind_overridden=false.
 */
export const tasksRepo = {
  ...base,

  /** All tasks for one day: signal first, top-3 first, then by creation. */
  listForDate(db: Db, date: ISODate) {
    return base.list(db, {
      filters: [{ column: "task_date", op: "eq", value: date }],
      order: [{ column: "kind", ascending: false }, { column: "is_top3", ascending: false }, { column: "created_at" }],
    });
  },

  listBetween(db: Db, from: ISODate, to: ISODate) {
    return base.list(db, {
      filters: [
        { column: "task_date", op: "gte", value: from },
        { column: "task_date", op: "lte", value: to },
      ],
      order: [{ column: "task_date" }, { column: "created_at" }],
    });
  },

  /** One-tap signal/noise flip (marks the task as overridden). */
  setKind(db: Db, id: string, kind: "signal" | "noise") {
    return base.update(db, id, { kind, kind_overridden: true });
  },

  /** Return a task to its asset-derived kind. */
  resetKind(db: Db, id: string) {
    return base.update(db, id, { kind_overridden: false });
  },

  /**
   * Carries open tasks from one day to another, the way the sheet rolls work
   * forward: each gets a copy on `to` (linked by carried_from) and the original
   * is marked "carried". `only` limits it to some task ids.
   */
  async carryOver(db: Db, from: ISODate, to: ISODate, only?: Set<string> | null): Promise<{ created: Task[]; carried: string[] }> {
    const dayTasks = await tasksRepo.listForDate(db, from);
    const candidates = carryCandidates(dayTasks).filter((t) => !only || only.has(t.id));
    if (!candidates.length) return { created: [], carried: [] };

    const copies = candidates.map((t) =>
      taskSchema.parse({
        title: t.title,
        task_date: to,
        asset_id: t.asset_id,
        project_id: t.project_id,
        // Keep a pinned kind pinned; otherwise let the asset decide again.
        ...(t.kind_overridden ? { kind: t.kind, kind_overridden: true } : {}),
        // Started/blocked stay as they were; partly-done work continues as "Started".
        status: t.status === "in_progress" || t.status === "blocked" ? t.status : t.status === "partial" ? "in_progress" : "todo",
        status_note: t.status_note,
        priority: t.priority,
        links: t.links,
        notes: t.notes,
        carried_from: t.id,
      }),
    );
    const { data: created, error } = await db.from("tasks").insert(copies).select("*");
    if (error) throw toDataError(error);

    const carried = candidates.map((t) => t.id);
    const { error: markError } = await db.from("tasks").update({ status: CARRIED_STATUS }).in("id", carried);
    if (markError) throw toDataError(markError);
    return { created: created ?? [], carried };
  },
};
