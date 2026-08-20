"use client";

import { Check, X, ExternalLink } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { StarRating, StatusBadge, TypeBadge, formatDate } from "./bits";
import type { SubmissionRow } from "@/lib/types";

/**
 * The phone layout for the queue.
 *
 * An eight-column table does not survive a 390px viewport. Hiding individual columns was
 * the first attempt and it broke the table's own layout — header and body cells
 * disagreed about which columns existed, so they overlapped. A card per submission keeps
 * every field readable, keeps selection and the two actions reachable with a thumb, and
 * shares all of its state with the desktop table above it.
 */
export function QueueCards({
  rows,
  isSelected,
  onToggle,
  onOpen,
  onDecide,
  canReview,
  pendingIds,
  faded,
}: {
  rows: SubmissionRow[];
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onDecide: (id: string, decision: "approved" | "rejected") => void;
  canReview: boolean;
  pendingIds: Set<string>;
  faded: boolean;
}) {
  return (
    <ul className={cn("divide-y md:hidden", faded && "opacity-60")}>
      {rows.map((row) => {
        const selected = canReview && isSelected(row.publicId);
        const busy = pendingIds.has(row.publicId);

        return (
          <li
            key={row.publicId}
            className={cn("flex gap-3 p-3", selected && "bg-muted/50", busy && "opacity-50")}
          >
            {canReview && (
              <Checkbox
                checked={selected}
                onCheckedChange={() => onToggle(row.publicId)}
                aria-label={`Select submission from ${row.customerName}`}
                className="mt-1 shrink-0"
              />
            )}

            <button
              type="button"
              onClick={() => onOpen(row.publicId)}
              className="min-w-0 flex-1 space-y-1.5 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="truncate font-medium">{row.customerName}</span>
                <StatusBadge status={row.status} />
              </div>

              {(row.jobTitle || row.company) && (
                <p className="truncate text-xs text-muted-foreground">
                  {[row.jobTitle, row.company].filter(Boolean).join(" · ")}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <StarRating value={row.rating} />
                <TypeBadge type={row.type} />
                {row.sourceUrl && (
                  <ExternalLink className="size-3 text-muted-foreground" aria-label="Has a link" />
                )}
                <span className="text-xs text-muted-foreground">{formatDate(row.submittedAt)}</span>
              </div>

              <p className="line-clamp-2 text-sm text-muted-foreground">
                {row.bodyPreview}
                {row.truncated && "…"}
              </p>
            </button>

            {canReview && (
              <div className="flex shrink-0 flex-col gap-1">
                <Button
                  size="icon" variant="ghost"
                  className="size-8 text-emerald-600"
                  disabled={busy || row.status === "approved"}
                  onClick={() => onDecide(row.publicId, "approved")}
                  aria-label={`Approve submission from ${row.customerName}`}
                >
                  <Check className="size-4" />
                </Button>
                <Button
                  size="icon" variant="ghost"
                  className="size-8 text-rose-600"
                  disabled={busy || row.status === "rejected"}
                  onClick={() => onDecide(row.publicId, "rejected")}
                  aria-label={`Reject submission from ${row.customerName}`}
                >
                  <X className="size-4" />
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
