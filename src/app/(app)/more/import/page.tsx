import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/page-skeleton";
import { PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth";
import { assetsRepo } from "@/lib/data/assets";
import type { MatchAsset } from "@/lib/import/signal-sheet";
import { ImportView } from "./import-view";

export const metadata: Metadata = { title: "Import sheet" };

export default function ImportPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ImportContent />
    </Suspense>
  );
}

async function ImportContent() {
  const { db } = await requireUser();
  const assets = await assetsRepo.list(db, { includeKilled: true });
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Import your Signal vs Noise sheet" description="Bring your history in so Insights shows your real patterns. Safe to run again: nothing is duplicated." />
      <ImportView
        assets={assets.map((a): MatchAsset => ({ id: a.id, name: a.name, url: a.url, parent_id: a.parent_id, attention: a.attention as MatchAsset["attention"] }))}
      />
    </div>
  );
}
