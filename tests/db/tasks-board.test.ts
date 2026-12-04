/**
 * Signal vs Noise board against a real (local) Supabase, through the same
 * data helpers the server actions use: create, kind derivation from the
 * section, carry-over, top-3 and delete/undo.
 *
 * Run: npm run test:db   (local stack only; see .env.test.local)
 */
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { tasksRepo } from "@/lib/data/tasks";
import { kindForSection } from "@/lib/tasks/day";
import { buildInsights } from "@/lib/tasks/insights";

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

describe.skipIf(!enabled)("database: Signal vs Noise board", () => {
  let userId = "";
  let db: Db;
  let active: { id: string; attention: string };
  let work: { id: string; attention: string };
  const D1 = "2026-11-18";
  const D2 = "2026-11-19";

  beforeAll(async () => {
    const email = `board-${run}@test.local`;
    const password = `pw-${run}-Aa1!`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    db = createClient<Database>(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: e2 } = await db.auth.signInWithPassword({ email, password });
    if (e2) throw e2;
    const { error: e3 } = await db.rpc("bootstrap_user");
    if (e3) throw e3;
    const { data: assets } = await db.from("assets").select("id, name, attention");
    active = assets!.find((a) => a.name === "Mispar Technologies")!;
    work = assets!.find((a) => a.name === "RoomCraft Marketplace")!;
  }, 90_000);

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it("adding to a section derives or pins kind like the sheet's columns", async () => {
    // Signal column + active asset: derived (not pinned).
    const a = await tasksRepo.create(db, { title: "Implement offline mode", task_date: D1, asset_id: active.id, ...kindForSection("signal", "active") });
    expect(a).toMatchObject({ kind: "signal", kind_overridden: false });

    // Signal column + work asset: pinned to signal.
    const b = await tasksRepo.create(db, { title: "Fix RoomCraft GoogleFlow errors", task_date: D1, asset_id: work.id, ...kindForSection("signal", "work") });
    expect(b).toMatchObject({ kind: "signal", kind_overridden: true });

    // Noise column, no asset: pinned to noise.
    const c = await tasksRepo.create(db, { title: "Duolingo practice", task_date: D1, ...kindForSection("noise", null) });
    expect(c).toMatchObject({ kind: "noise", kind_overridden: true });

    // Noise column + work asset: derived noise.
    const d = await tasksRepo.create(db, { title: "Review Q4 roadmap", task_date: D1, asset_id: work.id, status: "done", ...kindForSection("noise", "work") });
    expect(d).toMatchObject({ kind: "noise", kind_overridden: false });
    expect(d.done_at).not.toBeNull();
  });

  it("carries open tasks to the next day and marks the originals carried", async () => {
    const before = await tasksRepo.listForDate(db, D1);
    await tasksRepo.update(db, before.find((t) => t.title === "Implement offline mode")!.id, { status: "in_progress", status_note: "Partial" });

    const res = await tasksRepo.carryOver(db, D1, D2);
    expect(res.created).toHaveLength(3); // the done task stays behind
    expect(new Set(res.created.map((t) => t.title))).toEqual(new Set(["Implement offline mode", "Fix RoomCraft GoogleFlow errors", "Duolingo practice"]));

    const offline = res.created.find((t) => t.title === "Implement offline mode")!;
    expect(offline).toMatchObject({ task_date: D2, status: "in_progress", status_note: "Partial", kind: "signal", kind_overridden: false });
    expect(offline.carried_from).not.toBeNull();
    // Pinned kinds stay pinned.
    expect(res.created.find((t) => t.title === "Fix RoomCraft GoogleFlow errors")).toMatchObject({ kind: "signal", kind_overridden: true, status: "todo" });

    const after = await tasksRepo.listForDate(db, D1);
    expect(after.filter((t) => t.status === "carried")).toHaveLength(3);
    expect(after.filter((t) => t.status === "done")).toHaveLength(1);

    // Running it again carries nothing (originals are closed now).
    expect((await tasksRepo.carryOver(db, D1, D2)).created).toHaveLength(0);
  });

  it("carries only the chosen task when ids are given", async () => {
    const t = await tasksRepo.create(db, { title: "Send ARM reminder", task_date: D2 });
    const other = await tasksRepo.create(db, { title: "Stay put", task_date: D2 });
    const res = await tasksRepo.carryOver(db, D2, "2026-11-20", new Set([t.id]));
    expect(res.created.map((c) => c.title)).toEqual(["Send ARM reminder"]);
    expect((await tasksRepo.get(db, other.id))?.status).toBe("todo");
  });

  it("deletes and restores a task with the same id (undo)", async () => {
    const t = await tasksRepo.create(db, { title: "Undo me", task_date: D2, is_top3: true, links: ["studybridge.mispartechnologies.com"] });
    const removed = await tasksRepo.remove(db, t.id);
    expect(await tasksRepo.get(db, t.id)).toBeNull();
    const back = await tasksRepo.restore(db, removed!);
    expect(back).toMatchObject({ id: t.id, title: "Undo me", is_top3: true, links: ["studybridge.mispartechnologies.com"] });
  });

  it("insights read the same rows: carried tasks don't count against a day", async () => {
    const rows = await tasksRepo.listBetween(db, D1, D2);
    const r = buildInsights(rows, D1, D2);
    expect(r.days[0]).toMatchObject({ date: D1, signalTotal: 0, noiseDone: 1, noiseTotal: 1 });
    expect(r.totals.carried).toBe(4); // 3 from D1 + "Send ARM reminder" from D2
  });
});
