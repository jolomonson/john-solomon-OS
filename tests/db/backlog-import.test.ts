/**
 * Backlog, sheet statuses and the Google Sheet import against a real (local)
 * Supabase, through the same helpers the server actions use.
 *
 * Run: npm run test:db   (local stack only; see .env.test.local)
 */
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { backlogRepo } from "@/lib/data/backlog";
import { importSignalSheet } from "@/lib/data/sheet-import";
import { tasksRepo } from "@/lib/data/tasks";
import { parseSignalSheet, type MatchAsset } from "@/lib/import/signal-sheet";

if (existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(URL);
if (URL && !isLocal && process.env.ALLOW_REMOTE_DB_TESTS !== "1") {
  throw new Error(`Refusing to run DB tests against non-local Supabase (${URL}). Use .env.test.local.`);
}
const enabled = Boolean(URL && KEY && SERVICE);

type Db = SupabaseClient<Database>;
const admin = enabled ? createClient<Database>(URL, SERVICE, { auth: { persistSession: false } }) : (null as never);
const run = Date.now().toString(36);
const created: string[] = [];

async function makeUser(tag: string): Promise<{ id: string; db: Db }> {
  const email = `backlog-${tag}-${run}@test.local`;
  const password = `pw-${run}-${tag}-Aa1!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  created.push(data.user.id);
  const db = createClient<Database>(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: e2 } = await db.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  const { error: e3 } = await db.rpc("bootstrap_user");
  if (e3) throw e3;
  return { id: data.user.id, db };
}

const SHEET = [
  "Date,Days,Signal,Status,Noise,Status,Companies,",
  '"November 16, 2026",334,Implement offline mode for DineroSteppers,Done,Continue with errors fixing on RoomCraft GoogleFlow workflow,Done,,Apply for Mozilla Foundation',
  ",,Continue making changes on politicalbaby.ignitiohub.com,Started,,,,Read the Licklider paper",
  '"November 17, 2026",333,Setup Azure Portal for Mailnitio Application,Partial,Review Q4 Mispar Technologies Roadmap,,Mispar Technologies,Apply for Mozilla Foundation',
].join("\n");

describe.skipIf(!enabled)("database: backlog, statuses and sheet import", () => {
  let A: { id: string; db: Db };
  let B: { id: string; db: Db };
  let assets: MatchAsset[];

  beforeAll(async () => {
    A = await makeUser("a");
    B = await makeUser("b");
    const { data } = await A.db.from("assets").select("id, name, url, parent_id, attention");
    assets = (data ?? []) as MatchAsset[];
  }, 120_000);

  afterAll(async () => {
    for (const id of created) await admin.auth.admin.deleteUser(id);
  });

  it("task statuses use the sheet's words: Started and Partial", async () => {
    const { data } = await A.db.from("option_sets").select("value, label, sort").eq("set_key", "task_status").order("sort");
    expect(data?.map((o) => o.label)).toEqual(["To do", "Started", "Partial", "Done", "Blocked", "Carried"]);
    // bootstrap again: still exactly one Partial
    await A.db.rpc("bootstrap_user");
    const { count } = await A.db.from("option_sets").select("*", { count: "exact", head: true }).eq("set_key", "task_status").eq("value", "partial");
    expect(count).toBe(1);
  });

  it("backlog items are private to their owner", async () => {
    const item = await backlogRepo.create(A.db, { title: "Prepare a proposal to King's College London" });
    expect(item.status).toBe("open");
    const { data: seen } = await B.db.from("backlog_items").select("id").eq("id", item.id);
    expect(seen).toEqual([]);
    const { error } = await B.db.from("backlog_items").insert({ title: "sneaky", user_id: A.id });
    expect(error).not.toBeNull();
    // B can't attach its item to A's asset either.
    const { error: fk } = await B.db.from("backlog_items").insert({ title: "x", asset_id: assets[0].id });
    expect(fk?.code).toBe("23503");
  });

  it("scheduling a backlog item creates the task and links it", async () => {
    const mailnitio = assets.find((a) => a.name === "Mailnitio")!;
    const item = await backlogRepo.create(A.db, { title: "Test WhatsApp end-to-end flow", asset_id: mailnitio.id, links: ["sms.ednitio.com"] });
    const { item: after, task } = await backlogRepo.schedule(A.db, item.id, "2026-12-04");
    expect(task).toMatchObject({ title: "Test WhatsApp end-to-end flow", task_date: "2026-12-04", kind: "signal", asset_id: mailnitio.id, links: ["sms.ednitio.com"] });
    expect(after).toMatchObject({ status: "scheduled", task_id: task.id, scheduled_for: "2026-12-04" });
    await expect(backlogRepo.schedule(A.db, item.id, "2026-12-05")).rejects.toThrow(/already/);
  });

  it("carrying a Partial task continues it as Started", async () => {
    const t = await tasksRepo.create(A.db, { title: "Half-done thing", task_date: "2026-12-01", status: "partial" });
    const res = await tasksRepo.carryOver(A.db, "2026-12-01", "2026-12-02", new Set([t.id]));
    expect(res.created[0].status).toBe("in_progress");
  });

  it("imports the sheet: tasks with dates, statuses, companies and the backlog list", async () => {
    const parsed = parseSignalSheet(SHEET, assets);
    const r = await importSignalSheet(A.db, parsed, { updateExisting: true });
    expect(r).toMatchObject({ tasks: 5, backlog: 2 });

    const rows = await tasksRepo.listBetween(A.db, "2026-11-16", "2026-11-17");
    const imported = rows.filter((t) => t.source === "sheet_import");
    expect(imported).toHaveLength(5);
    expect(imported.find((t) => t.title.startsWith("Setup Azure"))).toMatchObject({ status: "partial", kind: "signal" });
    expect(imported.find((t) => t.title.startsWith("Continue with errors"))).toMatchObject({ kind: "noise", status: "done" });
    expect(imported.find((t) => t.title.startsWith("Review Q4"))).toMatchObject({ kind: "noise", kind_overridden: true });
    expect(imported.find((t) => t.title.includes("politicalbaby"))?.links).toEqual(["politicalbaby.ignitiohub.com"]);

    const backlog = await backlogRepo.listOpen(A.db);
    expect(backlog.filter((b) => b.source === "sheet_import").map((b) => b.title).sort()).toEqual(["Apply for Mozilla Foundation", "Read the Licklider paper"]);
  });

  it("re-importing never duplicates; the switch decides whether app edits survive", async () => {
    const parsed = parseSignalSheet(SHEET, assets);
    const azure = (await tasksRepo.listForDate(A.db, "2026-11-17")).find((t) => t.title.startsWith("Setup Azure"))!;
    await tasksRepo.update(A.db, azure.id, { status: "done" });
    const mozilla = (await backlogRepo.listOpen(A.db)).find((b) => b.title === "Apply for Mozilla Foundation")!;
    await backlogRepo.schedule(A.db, mozilla.id, "2026-12-04");

    // Off: existing rows untouched.
    await importSignalSheet(A.db, parsed, { updateExisting: false });
    expect((await tasksRepo.get(A.db, azure.id))?.status).toBe("done");

    // On: the sheet wins for tasks, but backlog status stays as set in the app.
    await importSignalSheet(A.db, parsed, { updateExisting: true });
    expect((await tasksRepo.get(A.db, azure.id))?.status).toBe("partial");
    expect((await backlogRepo.get(A.db, mozilla.id))?.status).toBe("scheduled");

    const all = await tasksRepo.listBetween(A.db, "2026-11-16", "2026-11-17");
    expect(all.filter((t) => t.source === "sheet_import")).toHaveLength(5);
    const { count } = await A.db.from("backlog_items").select("*", { count: "exact", head: true }).eq("source", "sheet_import");
    expect(count).toBe(2);
  });
});
