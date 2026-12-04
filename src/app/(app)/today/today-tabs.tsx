import Link from "next/link";
import { cn } from "@/lib/utils";

/** Switch between managing the day and reading the trends. */
export function TodayTabs({ current, date }: { current: "board" | "backlog" | "insights"; date?: string }) {
  const tabs = [
    { key: "board", label: "Board", href: date ? `/today?date=${date}` : "/today" },
    { key: "backlog", label: "Backlog", href: "/today/backlog" },
    { key: "insights", label: "Insights", href: "/today/insights" },
  ] as const;
  return (
    <nav className="mb-3 flex gap-1 border-b text-sm" aria-label="Today views">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={current === t.key ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-1.5",
            current === t.key ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
