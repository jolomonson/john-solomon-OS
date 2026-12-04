import type { SheetImport } from "@/lib/import/signal-sheet";
import { toDataError } from "./errors";
import type { Db } from "./repo";

export type ImportResult = { tasks: number; backlog: number; skippedExisting: boolean };

const BATCH = 200;

/**
 * Writes a parsed sheet. Rows are keyed by import_key, so importing the same
 * sheet again never duplicates anything:
 *  - updateExisting = true: rows imported before take the sheet's current
 *    title/status/asset (the sheet is the source of truth while you switch over);
 *  - updateExisting = false: rows imported before are left exactly as they are.
 * Backlog items keep their app-side status (scheduled/done) either way.
 */
export async function importSignalSheet(db: Db, parsed: SheetImport, opts: { updateExisting: boolean }): Promise<ImportResult> {
  const taskRows = parsed.tasks.map((t) => ({
    title: t.title,
    task_date: t.task_date,
    kind: t.kind,
    kind_overridden: t.kind_overridden,
    asset_id: t.asset_id,
    status: t.status,
    links: t.links,
    source: "sheet_import",
    import_key: t.import_key,
  }));
  for (let i = 0; i < taskRows.length; i += BATCH) {
    const { error } = await db
      .from("tasks")
      .upsert(taskRows.slice(i, i + BATCH), { onConflict: "user_id,import_key", ignoreDuplicates: !opts.updateExisting });
    if (error) throw toDataError(error);
  }

  const backlogRows = parsed.backlog.map((b) => ({
    title: b.title,
    asset_id: b.asset_id,
    links: b.links,
    source: "sheet_import",
    import_key: b.import_key,
  }));
  for (let i = 0; i < backlogRows.length; i += BATCH) {
    const { error } = await db
      .from("backlog_items")
      .upsert(backlogRows.slice(i, i + BATCH), { onConflict: "user_id,import_key", ignoreDuplicates: !opts.updateExisting });
    if (error) throw toDataError(error);
  }

  return { tasks: taskRows.length, backlog: backlogRows.length, skippedExisting: !opts.updateExisting };
}
