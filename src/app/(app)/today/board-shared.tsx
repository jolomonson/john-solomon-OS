import { ATTENTION_STYLE } from "@/lib/attention";
import type { Attention } from "@/lib/schemas/portfolio";
import { cn } from "@/lib/utils";

export type BoardAsset = { id: string; name: string; attention: Attention };
export type BoardStatus = { value: string; label: string; color: string | null };

/** option_sets colour names → status pill classes. */
export const STATUS_COLOR: Record<string, string> = {
  slate: "bg-muted text-muted-foreground",
  blue: "bg-att-work/15 text-att-work",
  green: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  red: "bg-att-active/15 text-att-active",
  amber: "bg-att-maintenance/15 text-att-maintenance",
  purple: "bg-att-partnership/15 text-att-partnership",
};

export function AssetSelect({
  value,
  onChange,
  assets,
  emptyLabel,
  includeNone,
  className,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  assets: BoardAsset[];
  emptyLabel: string;
  includeNone?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  // Native select: fast, and the phone's own picker is the best one on mobile.
  const groups = (["active", "maintenance", "parked", "partnership", "work"] as const)
    .map((att) => ({ att, items: assets.filter((a) => a.attention === att) }))
    .filter((g) => g.items.length);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={cn("rounded-md border bg-background px-2 text-sm", className)} {...rest}>
      <option value="">{emptyLabel}</option>
      {includeNone && <option value="none">No asset</option>}
      {groups.map((g) => (
        <optgroup key={g.att} label={ATTENTION_STYLE[g.att].label}>
          {g.items.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

