"use server";

import { z } from "zod";
import { runAction, type ActionResult } from "@/lib/action-result";
import { assetsRepo } from "@/lib/data/assets";
import { DataError } from "@/lib/data/errors";
import { importSignalSheet, type ImportResult } from "@/lib/data/sheet-import";
import { parseSignalSheet, type MatchAsset } from "@/lib/import/signal-sheet";

const MAX_CSV = 5 * 1024 * 1024;

/**
 * Imports the Signal/Noise sheet. The CSV is parsed again here (never trust
 * rows built in the browser), against the user's own assets.
 */
export async function importSheet(csv: string, updateExisting: boolean): Promise<ActionResult<ImportResult & { warnings: string[] }>> {
  return runAction(async (db) => {
    const text = z.string().max(MAX_CSV, "That file is too big (5 MB max)").parse(csv);
    const assets = await assetsRepo.list(db, { includeKilled: true });
    const parsed = parseSignalSheet(
      text,
      assets.map((a): MatchAsset => ({ id: a.id, name: a.name, url: a.url, parent_id: a.parent_id, attention: a.attention as MatchAsset["attention"] })),
    );
    if (!parsed.tasks.length && !parsed.backlog.length) throw new DataError(parsed.warnings[0] ?? "Nothing to import in that file", "INVALID");
    const result = await importSignalSheet(db, parsed, { updateExisting: z.boolean().parse(updateExisting) });
    return { ...result, warnings: parsed.warnings };
  });
}
