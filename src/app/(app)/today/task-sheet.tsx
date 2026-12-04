"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Task } from "@/lib/data/tasks";
import { cn } from "@/lib/utils";
import { AssetSelect, type BoardAsset, type BoardStatus } from "./board-shared";

const formSchema = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(500),
  task_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  asset_id: z.string(),
  kindMode: z.enum(["auto", "signal", "noise"]),
  status: z.string().min(1),
  status_note: z.string().max(500),
  priority: z.enum(["high", "medium", "low"]),
  is_top3: z.boolean(),
  linksText: z.string(),
  notes: z.string().max(10_000),
});
type FormInput = z.infer<typeof formSchema>;
export type TaskFormValues = Omit<FormInput, "linksText"> & { links: string[] };

function toForm(task: Task | null, defaults: { task_date: string }): FormInput {
  return {
    title: task?.title ?? "",
    task_date: task?.task_date ?? defaults.task_date,
    asset_id: task?.asset_id ?? "",
    kindMode: task ? (task.kind_overridden ? (task.kind as "signal" | "noise") : "auto") : "auto",
    status: task?.status ?? "todo",
    status_note: task?.status_note ?? "",
    priority: (task?.priority as FormInput["priority"]) ?? "medium",
    is_top3: task?.is_top3 ?? false,
    linksText: (task?.links ?? []).join("\n"),
    notes: task?.notes ?? "",
  };
}

/** Create/edit a task in full: a side sheet on desktop, full screen on mobile. */
export function TaskSheet({
  open,
  onOpenChange,
  task,
  defaults,
  assets,
  statuses,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task | null;
  defaults: { task_date: string; kindMode?: "auto" };
  assets: BoardAsset[];
  statuses: BoardStatus[];
  onSubmit: (values: TaskFormValues) => Promise<boolean>;
}) {
  const form = useForm<FormInput>({ resolver: zodResolver(formSchema), defaultValues: toForm(task, defaults) });
  const { register, handleSubmit, control, reset, formState } = form;

  useEffect(() => {
    if (open) reset(toForm(task, defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the sheet opens for a task
  }, [open, task?.id]);

  const submit = handleSubmit(async ({ linksText, ...rest }) => {
    const links = linksText.split(/\s+/).map((s) => s.trim()).filter(Boolean);
    const ok = await onSubmit({ ...rest, links });
    if (ok) onOpenChange(false);
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{task ? "Edit task" : "New task"}</SheetTitle>
          <SheetDescription>{task?.carried_from ? "Carried in from an earlier day." : "Signal moves a goal forward. Noise keeps the lights on."}</SheetDescription>
        </SheetHeader>

        <form id="task-form" onSubmit={submit} className="grid gap-4 px-4">
          <Field label="Title" error={formState.errors.title?.message}>
            <Textarea {...register("title")} rows={2} autoFocus={!task} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <Input type="date" {...register("task_date")} />
            </Field>
            <Field label="Asset">
              <Controller
                control={control}
                name="asset_id"
                render={({ field }) => <AssetSelect value={field.value} onChange={field.onChange} assets={assets} emptyLabel="No asset" className="h-9 w-full" />}
              />
            </Field>
          </div>

          <Field label="Signal or noise">
            <Controller
              control={control}
              name="kindMode"
              render={({ field }) => (
                <div className="grid grid-cols-3 rounded-md border p-0.5 text-sm" role="radiogroup">
                  {(["auto", "signal", "noise"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={field.value === k}
                      onClick={() => field.onChange(k)}
                      className={cn("rounded px-2 py-1 capitalize", field.value === k ? "bg-muted font-medium" : "text-muted-foreground")}
                    >
                      {k === "auto" ? "From asset" : k}
                    </button>
                  ))}
                </div>
              )}
            />
            <p className="text-xs text-muted-foreground">From asset: active assets are signal, everything else is noise.</p>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Status">
              <select {...register("status")} className="h-9 rounded-md border bg-background px-2 text-sm">
                {statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select {...register("priority")} className="h-9 rounded-md border bg-background px-2 text-sm">
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </Field>
          </div>

          <Field label="Status note">
            <Input {...register("status_note")} placeholder="e.g. waiting on ARM's reply" />
          </Field>

          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Top 3 for the day
              <span className="block text-xs text-muted-foreground">The three things that make today a win.</span>
            </span>
            <Controller control={control} name="is_top3" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
          </label>

          <Field label="Links (one per line)">
            <Textarea {...register("linksText")} rows={2} placeholder="politicalbaby.ignitiohub.com" />
          </Field>

          <Field label="Notes">
            <Textarea {...register("notes")} rows={4} />
          </Field>
        </form>

        <SheetFooter>
          <Button type="submit" form="task-form" disabled={formState.isSubmitting}>
            {formState.isSubmitting ? "Saving…" : task ? "Save" : "Add task"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
