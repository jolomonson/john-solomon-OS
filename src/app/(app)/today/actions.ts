"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { DataError } from "@/lib/data/errors";
import type { Db } from "@/lib/data/repo";
import { tasksRepo, type Task } from "@/lib/data/tasks";
import { isoDate, uuid } from "@/lib/schemas/common";
import { taskSchema, taskUpdateSchema } from "@/lib/schemas/portfolio";
import { MAX_TOP3 } from "@/lib/tasks/day";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

async function run<T>(fn: (db: Db) => Promise<T>): Promise<ActionResult<T>> {
  try {
    const { db } = await requireUser();
    return { ok: true, data: await fn(db) };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input", code: "INVALID" };
    if (e instanceof DataError) return { ok: false, error: e.message, code: e.code };
    // redirect() from requireUser must propagate.
    if (e && typeof e === "object" && "digest" in e) throw e;
    console.error(e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

/** Top 3 means three: refuse a fourth on the same day. */
async function assertTop3Room(db: Db, date: string, exceptId?: string) {
  const top = await tasksRepo.list(db, {
    filters: [
      { column: "task_date", op: "eq", value: date },
      { column: "is_top3", op: "eq", value: true },
    ],
  });
  if (top.filter((t) => t.id !== exceptId).length >= MAX_TOP3) {
    throw new DataError(`You already have ${MAX_TOP3} top tasks for this day. Unstar one first.`, "TOP3_FULL");
  }
}

export async function createTask(input: z.input<typeof taskSchema>): Promise<ActionResult<Task>> {
  return run(async (db) => {
    const values = taskSchema.parse(input);
    if (values.is_top3) await assertTop3Room(db, values.task_date);
    return tasksRepo.create(db, values);
  });
}

export async function updateTask(id: string, patch: z.input<typeof taskUpdateSchema>): Promise<ActionResult<Task>> {
  return run(async (db) => {
    const taskId = uuid.parse(id);
    const values = taskUpdateSchema.parse(patch);
    if (values.is_top3 || values.task_date) {
      const current = await tasksRepo.get(db, taskId);
      if (!current) throw new DataError("Not found", "NOT_FOUND");
      const willBeTop3 = values.is_top3 ?? current.is_top3;
      if (willBeTop3) await assertTop3Room(db, values.task_date ?? current.task_date, taskId);
    }
    return tasksRepo.update(db, taskId, values);
  });
}

/** Deletes and returns the row so the UI can offer a 5-second undo. */
export async function deleteTask(id: string): Promise<ActionResult<Task | null>> {
  return run((db) => tasksRepo.remove(db, uuid.parse(id)));
}

/** Undo for deleteTask: re-inserts the same task (same id). Only known columns are accepted. */
export async function restoreTask(row: Task): Promise<ActionResult<Task>> {
  return run(async (db) => {
    const values = taskSchema.parse(row);
    return tasksRepo.restore(db, { ...values, id: uuid.parse(row.id), created_at: row.created_at } as Task);
  });
}

/**
 * Carries open tasks from one day to another, the way the sheet rolls work
 * forward: each gets a copy on `toDate` (linked by carried_from) and the
 * original is marked "carried". Pass `ids` to carry only some of them.
 */
export async function carryOver(
  fromDate: string,
  toDate: string,
  ids?: string[],
): Promise<ActionResult<{ created: Task[]; carried: string[] }>> {
  return run(async (db) => {
    const from = isoDate.parse(fromDate);
    const to = isoDate.parse(toDate);
    if (from === to) throw new DataError("Pick a different day to carry to", "INVALID");
    const only = ids ? new Set(z.array(uuid).parse(ids)) : null;

    return tasksRepo.carryOver(db, from, to, only);
  });
}
