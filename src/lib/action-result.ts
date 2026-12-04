import "server-only";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { DataError } from "@/lib/data/errors";
import type { Db } from "@/lib/data/repo";

/** What every server action returns: the data, or a message the UI can toast. */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

/** Runs a server action body for the signed-in user and turns errors into ActionResult. */
export async function runAction<T>(fn: (db: Db) => Promise<T>): Promise<ActionResult<T>> {
  try {
    const { db } = await requireUser();
    return { ok: true, data: await fn(db) };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input", code: "INVALID" };
    if (e instanceof DataError) return { ok: false, error: e.message, code: e.code };
    // redirect()/notFound() from requireUser must propagate.
    if (e && typeof e === "object" && "digest" in e) throw e;
    console.error(e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
