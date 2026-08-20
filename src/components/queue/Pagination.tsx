"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCount } from "@/lib/format";

/**
 * Page numbers rather than infinite scroll: the brief says they will "jump deep into
 * the list", and a reviewer working a queue needs to know where they are.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  disabled,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  disabled?: boolean;
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
      <p className="text-muted-foreground" aria-live="polite">
        {total === 0 ? "No results" : <>Showing <strong className="text-foreground">{formatCount(first)}–{formatCount(last)}</strong> of <strong className="text-foreground">{formatCount(total)}</strong></>}
      </p>

      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon" className="size-8" disabled={disabled || page <= 1}
          onClick={() => onPage(1)} aria-label="First page">
          <ChevronsLeft className="size-4" />
        </Button>
        <Button variant="outline" size="icon" className="size-8" disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </Button>

        <span className="px-2 text-muted-foreground">
          Page <strong className="text-foreground">{formatCount(page)}</strong> of {formatCount(lastPage)}
        </span>

        <Button variant="outline" size="icon" className="size-8" disabled={disabled || page >= lastPage}
          onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </Button>
        <Button variant="outline" size="icon" className="size-8" disabled={disabled || page >= lastPage}
          onClick={() => onPage(lastPage)} aria-label="Last page">
          <ChevronsRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
