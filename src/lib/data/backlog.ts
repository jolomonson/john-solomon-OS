import type { ISODate } from "@/lib/dates";
import { backlogItemSchema, backlogItemUpdateSchema } from "@/lib/schemas/backlog";
import { DataError } from "./errors";
import { createRepo, type Db, type Row } from "./repo";
import { tasksRepo, type Task } from "./tasks";

export type BacklogItem = Row<"backlog_items">;

const base = createRepo("backlog_items", {
  create: backlogItemSchema,
  update: backlogItemUpdateSchema,
  defaultOrder: [{ column: "created_at" }],
  searchColumns: ["title", "notes"],
});

/** Data access for public.backlog_items: things to do that don't have a day yet. */
export const backlogRepo = {
  ...base,

  listOpen(db: Db) {
    return base.list(db, { filters: [{ column: "status", op: "eq", value: "open" }] });
  },

  /** Recently scheduled, done or dropped items (most recent first). */
  listClosed(db: Db, limit = 30) {
    return base.list(db, {
      filters: [{ column: "status", op: "neq", value: "open" }],
      order: [{ column: "updated_at", ascending: false }],
      limit,
    });
  },

  /**
   * Puts an item on a day: creates the task (kind derived from its asset, like
   * any new task) and marks the item scheduled, linked to that task.
   */
  async schedule(db: Db, id: string, date: ISODate): Promise<{ item: BacklogItem; task: Task }> {
    const item = await base.get(db, id);
    if (!item) throw new DataError("Not found", "NOT_FOUND");
    if (item.status !== "open") throw new DataError("That item is already scheduled or closed", "INVALID");
    const task = await tasksRepo.create(db, {
      title: item.title,
      task_date: date,
      asset_id: item.asset_id,
      priority: item.priority as "high" | "medium" | "low",
      links: item.links,
      notes: item.notes,
    });
    const updated = await base.update(db, id, { status: "scheduled", task_id: task.id, scheduled_for: date });
    return { item: updated, task };
  },
};
