"use client";

import { useState } from "react";
import { Check, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatCount } from "@/lib/format";

/**
 * The bar that appears once anything is selected, plus the escalation from
 * "this page" to "everything matching the filter".
 *
 * The escalation is the point of the whole screen: a reviewer filters, then acts on the
 * entire result set. Selecting 18,000 rows must not mean enumerating 18,000 ids, so the
 * UI simply switches mode and the request carries the filter instead.
 */
export function SelectionBar({
  selectedCount,
  pageCount,
  totalMatching,
  isAllMatching,
  canEscalate,
  onSelectAllMatching,
  onClear,
  onAct,
  busy,
}: {
  selectedCount: number;
  pageCount: number;
  totalMatching: number;
  isAllMatching: boolean;
  canEscalate: boolean;
  onSelectAllMatching: () => void;
  onClear: () => void;
  onAct: (action: "approve" | "reject") => void;
  busy: boolean;
}) {
  const [confirm, setConfirm] = useState<"approve" | "reject" | null>(null);

  if (selectedCount === 0) return null;

  // Acting on more than a screenful is worth a confirmation step; a handful is not.
  const needsConfirm = isAllMatching || selectedCount > pageCount;

  function act(action: "approve" | "reject") {
    if (needsConfirm) setConfirm(action);
    else onAct(action);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b bg-primary/5 px-4 py-2.5 text-sm">
        <span className="font-medium tabular-nums">
          {formatCount(selectedCount)} selected
        </span>

        {canEscalate && !isAllMatching && (
          <button
            type="button"
            onClick={onSelectAllMatching}
            className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
          >
            Select all {formatCount(totalMatching)} matching this filter
          </button>
        )}

        {isAllMatching && (
          <span className="text-muted-foreground">
            Everything matching the current filter is selected.
          </span>
        )}

        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onClear} disabled={busy}>
            Clear
          </Button>
          <Button size="sm" variant="outline" onClick={() => act("reject")} disabled={busy}
            className="gap-1.5 text-rose-700 hover:text-rose-800 dark:text-rose-300">
            <X className="size-3.5" /> Reject
          </Button>
          <Button size="sm" onClick={() => act("approve")} disabled={busy} className="gap-1.5">
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            Approve
          </Button>
        </div>
      </div>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm === "approve" ? "Approve" : "Reject"} {formatCount(selectedCount)} submissions?
            </DialogTitle>
            <DialogDescription>
              This {confirm === "approve" ? "approves" : "rejects"}{" "}
              {formatCount(selectedCount)} submissions and notifies each customer.
            </DialogDescription>
          </DialogHeader>

          <p className="text-sm text-muted-foreground">
            It runs in the background, so you can keep working. Submissions someone else has
            already decided are skipped, and anything submitted after now is left alone.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              onClick={() => {
                const action = confirm;
                setConfirm(null);
                if (action) onAct(action);
              }}
            >
              Yes, {confirm} {formatCount(selectedCount)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
