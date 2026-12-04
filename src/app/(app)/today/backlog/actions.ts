"use server";

import type { z } from "zod";
import { runAction, type ActionResult } from "@/lib/action-result";
import { backlogRepo, type BacklogItem } from "@/lib/data/backlog";
import type { Task } from "@/lib/data/tasks";
import { isoDate, uuid } from "@/lib/schemas/common";
import { backlogItemSchema, backlogItemUpdateSchema } from "@/lib/schemas/backlog";

export async function createBacklogItem(input: z.input<typeof backlogItemSchema>): Promise<ActionResult<BacklogItem>> {
  return runAction((db) => backlogRepo.create(db, input));
}

export async function updateBacklogItem(id: string, patch: z.input<typeof backlogItemUpdateSchema>): Promise<ActionResult<BacklogItem>> {
  return runAction((db) => backlogRepo.update(db, uuid.parse(id), patch));
}

export async function deleteBacklogItem(id: string): Promise<ActionResult<BacklogItem | null>> {
  return runAction((db) => backlogRepo.remove(db, uuid.parse(id)));
}

/** Undo for deleteBacklogItem: same id, only known columns. */
export async function restoreBacklogItem(row: BacklogItem): Promise<ActionResult<BacklogItem>> {
  return runAction(async (db) => {
    const values = backlogItemSchema.parse(row);
    return backlogRepo.restore(db, { ...values, id: uuid.parse(row.id), created_at: row.created_at } as BacklogItem);
  });
}

export async function scheduleBacklogItem(id: string, date: string): Promise<ActionResult<{ item: BacklogItem; task: Task }>> {
  return runAction((db) => backlogRepo.schedule(db, uuid.parse(id), isoDate.parse(date)));
}
