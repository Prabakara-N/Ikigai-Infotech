"use client";

import { Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BulkJob } from "@/lib/types";
import { formatCount } from "@/lib/format";

/**
 * Live progress for a running bulk job.
 *
 * The job is deliberately not awaited by the request that started it, so this is how the
 * reviewer sees it through. Skipped rows are reported rather than hidden: if two people
 * were working the queue at once, that number is the honest answer to "why 18,430 and
 * not 18,432?".
 */
export function BulkProgress({ job, onDismiss }: { job: BulkJob; onDismiss: () => void }) {
  const running = job.status === "queued" || job.status === "running";
  const percent = job.totalCount === 0 ? 100 : Math.round((job.processedCount / job.totalCount) * 100);
  const verb = job.action === "approve" ? "Approving" : "Rejecting";
  const done = job.action === "approve" ? "Approved" : "Rejected";

  return (
    <div className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-2.5 text-sm">
      {running && <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />}
      {job.status === "completed" && <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden />}
      {(job.status === "failed" || job.status === "cancelled") && (
        <AlertTriangle className="size-4 shrink-0 text-amber-600" aria-hidden />
      )}

      <div className="min-w-[220px] flex-1">
        <p className="font-medium">
          {running && <>{verb} {formatCount(job.processedCount)} of {formatCount(job.totalCount)}…</>}
          {job.status === "completed" && (
            <>
              {done} {formatCount(job.processedCount)} submissions
              {job.skippedCount > 0 && (
                <span className="font-normal text-muted-foreground">
                  {" "}· {formatCount(job.skippedCount)} skipped (already decided)
                </span>
              )}
            </>
          )}
          {job.status === "cancelled" && <>Cancelled after {formatCount(job.processedCount)}</>}
          {job.status === "failed" && <>Bulk action failed: {job.error ?? "unknown error"}</>}
        </p>

        {running && (
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar"
            aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>

      {!running && (
        <Button variant="ghost" size="sm" onClick={onDismiss}>Dismiss</Button>
      )}
    </div>
  );
}
