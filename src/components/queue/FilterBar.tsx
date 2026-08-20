"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { QueueParams } from "@/lib/useQueueParams";
import { STATUS_LABELS, TYPE_LABELS, type Status } from "@/lib/types";
import { formatCount } from "@/lib/format";

const STATUS_TABS: Status[] = ["pending", "approved", "rejected"];
/** Sentinel because Radix Select cannot hold an empty-string value. */
const ANY = "__any__";


/**
 * A filter dropdown with an "any" option.
 *
 * The underlying Select cannot hold an empty value, so absence is represented by a
 * sentinel — which must never be shown to the user. The render function below maps the
 * current value back to its label, so the trigger reads "Any type", not "__any__".
 */
function FilterSelect<T extends string>({
  value, onChange, placeholder, options, width = "w-[150px]",
}: {
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  placeholder: string;
  options: Array<{ value: string; label: string }>;
  width?: string;
}) {
  const labelFor = (raw: string) =>
    raw === ANY ? placeholder : (options.find((o) => o.value === raw)?.label ?? placeholder);

  return (
    <Select value={value ?? ANY} onValueChange={(v) => onChange(v === ANY ? undefined : (v as T))}>
      <SelectTrigger className={`h-8 ${width} text-xs`}>
        <SelectValue>{(raw: string) => labelFor(raw)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{placeholder}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FilterBar({
  params,
  counts,
  onChange,
  onClear,
}: {
  params: QueueParams;
  counts?: Record<Status, number>;
  onChange: (patch: Partial<QueueParams>) => void;
  onClear: () => void;
}) {
  // Local mirror so typing stays responsive; the URL updates on a debounce.
  const [search, setSearch] = useState(params.q ?? "");
  const [syncedQuery, setSyncedQuery] = useState(params.q ?? "");

  // Re-sync when the URL changes from elsewhere (back button, "clear filters").
  // Adjusted during render rather than in an effect, which would render the stale value
  // first and make the field flicker.
  if (syncedQuery !== (params.q ?? "")) {
    setSyncedQuery(params.q ?? "");
    setSearch(params.q ?? "");
  }

  useEffect(() => {
    const current = params.q ?? "";
    if (search === current) return;
    const timer = setTimeout(() => onChange({ q: search || undefined }), 300);
    return () => clearTimeout(timer);
    // onChange identity changes each render; depending on it would reset the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, params.q]);

  const hasFilters =
    Boolean(params.q || params.type || params.minRating || params.from || params.to || params.hasLink) ||
    params.status !== "pending";

  return (
    <div className="space-y-3 border-b px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* Status tabs carry counts so the reviewer can see the shape of the backlog. */}
        <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-1">
          {STATUS_TABS.map((status) => (
            <Button
              key={status}
              size="sm"
              variant={params.status === status ? "default" : "ghost"}
              className="h-7 gap-1.5 px-3 text-xs"
              onClick={() => onChange({ status })}
            >
              {STATUS_LABELS[status]}
              {counts && (
                <span className="tabular-nums opacity-70">{formatCount(counts[status] ?? 0)}</span>
              )}
            </Button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, company, testimonial or email…"
            className="h-9 pl-8"
            aria-label="Search submissions"
          />
        </div>

        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-muted-foreground" onClick={onClear}>
            <X className="size-3.5" /> Clear
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          value={params.type}
          onChange={(type) => onChange({ type })}
          placeholder="Any type"
          options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))}
        />

        <FilterSelect
          value={params.minRating ? String(params.minRating) : undefined}
          onChange={(v) => onChange({ minRating: v ? Number(v) : undefined })}
          placeholder="Any rating"
          options={[5, 4, 3, 2].map((n) => ({ value: String(n), label: `${n} stars & up` }))}
        />

        <FilterSelect
          value={params.hasLink}
          onChange={(hasLink) => onChange({ hasLink })}
          placeholder="Any link"
          width="w-[130px]"
          options={[
            { value: "yes", label: "Has a link" },
            { value: "no", label: "No link" },
          ]}
        />

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <label htmlFor="from" className="sr-only">From date</label>
          <Input id="from" type="date" value={params.from ?? ""} className="h-8 w-[145px] text-xs"
            onChange={(e) => onChange({ from: e.target.value || undefined })} />
          <span aria-hidden>→</span>
          <label htmlFor="to" className="sr-only">To date</label>
          <Input id="to" type="date" value={params.to ?? ""} className="h-8 w-[145px] text-xs"
            onChange={(e) => onChange({ to: e.target.value || undefined })} />
        </div>
      </div>
    </div>
  );
}
