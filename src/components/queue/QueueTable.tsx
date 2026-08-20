"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown, ExternalLink, Check, X } from "lucide-react";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { StarRating, StatusBadge, TypeBadge, formatDate } from "./bits";
import { TYPE_LABELS, type Sort, type SubmissionRow } from "@/lib/types";

interface Props {
  rows: SubmissionRow[];
  sort: Sort;
  order: "asc" | "desc";
  onSort: (sort: Sort) => void;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  onTogglePage: (selected: boolean) => void;
  allPageSelected: boolean;
  somePageSelected: boolean;
  onOpen: (id: string) => void;
  onDecide: (id: string, decision: "approved" | "rejected") => void;
  canReview: boolean;
  pendingIds: Set<string>;
  faded: boolean;
}

function SortHeader({
  label, column, sort, order, onSort, className,
}: {
  label: string; column: Sort; sort: Sort; order: "asc" | "desc";
  onSort: (s: Sort) => void; className?: string;
}) {
  const active = sort === column;
  const Icon = !active ? ChevronsUpDown : order === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead
      className={className}
      aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn("flex items-center gap-1 hover:text-foreground", active ? "text-foreground" : "text-muted-foreground")}
      >
        {label}
        <Icon className="size-3.5" aria-hidden />
      </button>
    </TableHead>
  );
}

export function QueueTable(props: Props) {
  const {
    rows, sort, order, onSort, isSelected, onToggle, onTogglePage,
    allPageSelected, somePageSelected, onOpen, onDecide, canReview, pendingIds, faded,
  } = props;

  return (
    <div className={cn("hidden overflow-x-auto transition-opacity md:block", faded && "opacity-60")}>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {canReview && (
              <TableHead className="w-10">
                <Checkbox
                  checked={allPageSelected}
                  indeterminate={somePageSelected && !allPageSelected}
                  onCheckedChange={(checked) => onTogglePage(checked === true)}
                  aria-label="Select all rows on this page"
                />
              </TableHead>
            )}
            <SortHeader label="Customer" column="customer_name" sort={sort} order={order} onSort={onSort} className="w-[21%]" />
            <SortHeader label="Rating" column="rating" sort={sort} order={order} onSort={onSort} className="w-[110px]" />
            <TableHead className="w-[120px]">Type</TableHead>
            <TableHead>Testimonial</TableHead>
            <SortHeader label="Received" column="submitted_at" sort={sort} order={order} onSort={onSort} className="w-[130px]" />
            <TableHead className="w-[110px]">Status</TableHead>
            {canReview && <TableHead className="w-[92px] text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>

        <TableBody>
          {rows.map((row) => {
            const selected = canReview && isSelected(row.publicId);
            const busy = pendingIds.has(row.publicId);

            return (
              <TableRow
                key={row.publicId}
                data-state={selected ? "selected" : undefined}
                className={cn("cursor-pointer", busy && "opacity-50")}
                onClick={() => onOpen(row.publicId)}
              >
                {canReview && (
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selected}
                      onCheckedChange={() => onToggle(row.publicId)}
                      aria-label={`Select submission from ${row.customerName}`}
                    />
                  </TableCell>
                )}

                <TableCell>
                  <div className="truncate font-medium leading-tight">{row.customerName}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[row.jobTitle, row.company].filter(Boolean).join(" · ") || "—"}
                  </div>
                  {/* Columns hidden on small screens fold into the row's own cell. */}
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground sm:hidden">
                    <span>{formatDate(row.submittedAt)}</span>
                    <span aria-hidden>·</span>
                    <span className="md:hidden">{TYPE_LABELS[row.type]}</span>
                  </div>
                </TableCell>

                <TableCell><StarRating value={row.rating} /></TableCell>

                <TableCell>
                  <div className="flex items-center gap-1">
                    <TypeBadge type={row.type} />
                    {row.sourceUrl && (
                      <ExternalLink className="size-3 text-muted-foreground" aria-label="Has a link" />
                    )}
                  </div>
                </TableCell>

                {/* TableCell defaults to whitespace-nowrap, which would defeat the clamp. */}
                <TableCell className="whitespace-normal">
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {row.bodyPreview}
                    {row.truncated && "…"}
                  </p>
                </TableCell>

                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {formatDate(row.submittedAt)}
                </TableCell>

                <TableCell><StatusBadge status={row.status} /></TableCell>

                {canReview && (
                  <TableCell onClick={(e) => e.stopPropagation()} className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="icon" variant="ghost" className="size-7 text-emerald-600 hover:text-emerald-700"
                        disabled={busy || row.status === "approved"}
                        onClick={() => onDecide(row.publicId, "approved")}
                        aria-label={`Approve submission from ${row.customerName}`}
                      >
                        <Check className="size-4" />
                      </Button>
                      <Button
                        size="icon" variant="ghost" className="size-7 text-rose-600 hover:text-rose-700"
                        disabled={busy || row.status === "rejected"}
                        onClick={() => onDecide(row.publicId, "rejected")}
                        aria-label={`Reject submission from ${row.customerName}`}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** Skeleton rows match the real row height so the layout does not jump when data lands. */
export function QueueTableSkeleton({ rows = 12, canReview }: { rows?: number; canReview: boolean }) {
  return (
    <div className="divide-y">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-[13px]">
          {canReview && <Skeleton className="size-4 shrink-0 rounded" />}
          <div className="w-[190px] space-y-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-3.5 w-[86px] shrink-0" />
          <Skeleton className="h-5 w-20 shrink-0 rounded-full" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="h-3.5 w-20 shrink-0" />
          <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}
