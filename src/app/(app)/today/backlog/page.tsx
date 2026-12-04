import { Suspense } from "react";
import type { Metadata } from "next";
import { PageSkeleton } from "@/components/page-skeleton";
import { requireUser } from "@/lib/auth";
import { ATTENTION_ORDER } from "@/lib/attention";
import { assetsRepo } from "@/lib/data/assets";
import { backlogRepo } from "@/lib/data/backlog";
import { getSettings } from "@/lib/data/settings";
import { programClock } from "@/lib/dates";
import type { BoardAsset } from "../board-shared";
import { TodayTabs } from "../today-tabs";
import { BacklogView } from "./backlog-view";

export const metadata: Metadata = { title: "Backlog" };

export default function BacklogPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BacklogContent />
    </Suspense>
  );
}

async function BacklogContent() {
  const [{ db }, settings] = await Promise.all([requireUser(), getSettings()]);
  const { today } = programClock(settings);
  const [open, closed, assets] = await Promise.all([backlogRepo.listOpen(db), backlogRepo.listClosed(db), assetsRepo.list(db)]);
  const boardAssets: BoardAsset[] = assets
    .map((a) => ({ id: a.id, name: a.name, attention: a.attention as BoardAsset["attention"] }))
    .sort((a, b) => ATTENTION_ORDER.indexOf(a.attention) - ATTENTION_ORDER.indexOf(b.attention) || a.name.localeCompare(b.name));

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-2">
        <h1 className="text-lg font-semibold tracking-tight">Signal vs Noise</h1>
        <p className="text-sm text-muted-foreground">Things to do that don&apos;t have a day yet. Put one on a day when its time comes.</p>
      </div>
      <TodayTabs current="backlog" />
      <BacklogView today={today} initialOpen={open} initialClosed={closed} assets={boardAssets} />
    </div>
  );
}
