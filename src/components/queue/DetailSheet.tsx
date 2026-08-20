"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Check, X, Loader2 } from "lucide-react";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchSubmission } from "@/lib/api";
import { StarRating, StatusBadge, TypeBadge, formatDateTime } from "./bits";

/**
 * Full testimonial plus its audit trail.
 *
 * The list deliberately ships a truncated body to keep the payload small, so the full
 * text is fetched only when a row is actually opened.
 */
export function DetailSheet({
  publicId,
  onClose,
  onDecide,
  canReview,
  busy,
}: {
  publicId: string | null;
  onClose: () => void;
  onDecide: (id: string, decision: "approved" | "rejected") => void;
  canReview: boolean;
  busy: boolean;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["submission", publicId],
    queryFn: () => fetchSubmission(publicId!),
    enabled: Boolean(publicId),
  });

  const submission = data?.submission;

  return (
    <Sheet open={Boolean(publicId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{submission?.customerName ?? "Submission"}</SheetTitle>
          <SheetDescription>
            {submission
              ? [submission.jobTitle, submission.company].filter(Boolean).join(" · ") || "No company on file"
              : "Loading submission…"}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-5 px-4 pb-6">
          {isLoading && (
            <div className="space-y-3 pt-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-4 w-32" />
            </div>
          )}

          {error && (
            <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              Could not load this submission. {(error as Error).message}
            </p>
          )}

          {submission && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={submission.status} />
                <TypeBadge type={submission.type} />
                <StarRating value={submission.rating} />
              </div>

              {/* Stored raw, rendered as text. React escapes it; no dangerouslySetInnerHTML. */}
              <blockquote className="whitespace-pre-wrap rounded-md border-l-2 border-primary/40 bg-muted/40 p-3 text-sm leading-relaxed">
                {submission.body}
              </blockquote>

              {submission.sourceUrl && (
                <a
                  href={submission.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1.5 break-all text-sm text-primary hover:underline"
                >
                  <ExternalLink className="size-3.5 shrink-0" />
                  {submission.sourceUrl}
                </a>
              )}

              <Separator />

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {submission.customerEmail && (
                  <>
                    <dt className="text-muted-foreground">Email</dt>
                    <dd className="break-all">{submission.customerEmail}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Received</dt>
                <dd>{formatDateTime(submission.submittedAt)}</dd>
                {submission.reviewedAt && (
                  <>
                    <dt className="text-muted-foreground">Reviewed</dt>
                    <dd>{formatDateTime(submission.reviewedAt)} by {submission.reviewedBy}</dd>
                  </>
                )}
                {submission.reviewNote && (
                  <>
                    <dt className="text-muted-foreground">Note</dt>
                    <dd>{submission.reviewNote}</dd>
                  </>
                )}
              </dl>

              <Separator />

              <section>
                <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  History
                </h3>
                {submission.events.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No recorded history — this submission came from the seed dataset.
                  </p>
                ) : (
                  <ol className="space-y-2 text-sm">
                    {submission.events.map((event, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
                        <span>
                          <strong className="font-medium capitalize">{event.action}</strong>
                          {event.fromStatus && <> from {event.fromStatus}</>} by {event.actor}
                          {event.bulkActionId && " (bulk action)"}
                          <span className="block text-xs text-muted-foreground">
                            {formatDateTime(event.createdAt)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {canReview && (
                <div className="flex gap-2 pt-1">
                  <Button
                    className="flex-1 gap-1.5"
                    disabled={busy || submission.status === "approved"}
                    onClick={() => onDecide(submission.publicId, "approved")}
                  >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                    Approve
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 gap-1.5"
                    disabled={busy || submission.status === "rejected"}
                    onClick={() => onDecide(submission.publicId, "rejected")}
                  >
                    <X className="size-4" /> Reject
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
