/**
 * Numbers for the life dashboard, as pure functions over rows the page loads.
 */

export type GoalRow = { category: string; status: string; progress: number | null };
export type CategorySummary = {
  category: string;
  label: string;
  goals: number;
  /** Goals with a measurable target (progress not null). */
  measured: number;
  /** Mean progress (0–1) of measured goals; null when none are measured. */
  progress: number | null;
  done: number;
  inProgress: number;
};

/** One row per goal category, in the option-set order, with mean progress of the measurable goals. */
export function summarizeGoals(goals: GoalRow[], categories: { value: string; label: string }[]): CategorySummary[] {
  return categories.map(({ value, label }) => {
    const list = goals.filter((g) => g.category === value && g.status !== "dropped");
    const measured = list.filter((g) => g.progress !== null);
    return {
      category: value,
      label,
      goals: list.length,
      measured: measured.length,
      progress: measured.length ? measured.reduce((s, g) => s + (g.progress ?? 0), 0) / measured.length : null,
      done: list.filter((g) => g.status === "done").length,
      inProgress: list.filter((g) => g.status === "in_progress").length,
    };
  });
}

/** Share of the 24 @ 24 year that has passed (0–1), from the clock's day number. */
export function yearElapsed(day: number, totalDays: number): number {
  if (totalDays <= 0) return 0;
  return Math.min(1, Math.max(0, (day - 1) / totalDays));
}
