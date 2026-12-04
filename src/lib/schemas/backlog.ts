import { z } from "zod";
import { optionalDate, optionalText, optionalUuid, requiredText, toUpdateSchema } from "./common";

export const BACKLOG_STATUS = ["open", "scheduled", "done", "dropped"] as const;
export type BacklogStatus = (typeof BACKLOG_STATUS)[number];

// ---- backlog_items (undated things to do; the sheet's column H) -------------
export const backlogItemSchema = z.object({
  title: requiredText(500),
  asset_id: optionalUuid,
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  status: z.enum(BACKLOG_STATUS).default("open"),
  notes: optionalText(),
  links: z
    .union([z.array(z.string()), z.string()])
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : (v ?? "").split(/\s+/)).map((s) => s.trim()).filter(Boolean)),
  task_id: optionalUuid,
  scheduled_for: optionalDate,
  source: z.string().default("app"),
  import_key: optionalText(200),
});
export const backlogItemUpdateSchema = toUpdateSchema(backlogItemSchema);
