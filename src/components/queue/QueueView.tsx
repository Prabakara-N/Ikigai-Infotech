"use client";

import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FilterBar } from "./FilterBar";
import { SelectionBar } from "./SelectionBar";
import { BulkProgress } from "./BulkProgress";
import { QueueTable, QueueTableSkeleton } from "./QueueTable";
import { QueueCards } from "./QueueCards";
import { EmptyState } from "./EmptyState";
import { Pagination } from "./Pagination";
import { DetailSheet } from "./DetailSheet";
import { useQueueParams, filterOnly, toSearchParams, type QueueParams } from "@/lib/useQueueParams";
import { useSelection } from "@/lib/useSelection";
import { decideSubmission, fetchBulkJob, fetchQueue, startBulkAction } from "@/lib/api";
import type { QueuePage, Role, Sort } from "@/lib/types";
import { formatCount } from "@/lib/format";

export function QueueView({
  role,
  initialData,
  initialParams,
}: {
  role: Role;
  initialData: QueuePage;
  initialParams: QueueParams;
}) {
  const { params, update, reset } = useQueueParams();
  const queryClient = useQueryClient();
  const canReview = role === "reviewer";

  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [jobId, setJobId] = useState<string | null>(null);

  // The server already rendered the first page for these exact params; reuse it so the
  // first paint needs no network round trip. Matters most on a slow connection.
  const isInitial = useMemo(
    () => toSearchParams(params).toString() === toSearchParams(initialParams).toString(),
    [params, initialParams],
  );

  const search = useMemo(() => {
    const sp = toSearchParams(params);
    sp.set("includeCounts", "1");
    return sp;
  }, [params]);

  const { data, isFetching, isPending, error, refetch } = useQuery({
    queryKey: ["queue", search.toString()],
    queryFn: () => fetchQueue(search),
    initialData: isInitial ? initialData : undefined,
    // Keeps the previous page on screen while the next loads, so paging never blanks
    // the table — the difference between "smooth" and "broken" on a slow link.
    placeholderData: keepPreviousData,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const selection = useSelection(total);

  // A filter change invalidates any selection: "all matching" would otherwise silently
  // come to mean a different set of rows than the reviewer agreed to.
  useEffect(() => {
    selection.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.toString()]);

  /* ---------------------------------------------------------------- single decision */

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      decideSubmission(id, decision),
    onMutate: ({ id }) => setPendingIds((prev) => new Set(prev).add(id)),
    onSuccess: (result, { decision }) => {
      if (result.unchanged) toast.info("Someone else already made that decision");
      else toast.success(decision === "approved" ? "Approved" : "Rejected");
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      setOpenId(null);
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: (_d, _e, { id }) =>
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      }),
  });

  /* ------------------------------------------------------------------- bulk actions */

  const bulk = useMutation({
    mutationFn: (action: "approve" | "reject") =>
      startBulkAction({
        action,
        // The filter goes over the wire, not the matching ids.
        filter: filterOnly(params),
        // Each mode carries its own list. Sending ticked rows as "exclusions" would act
        // on everything except them.
        mode: selection.isAllMatching ? "all_matching" : "explicit",
        excludedIds: selection.isAllMatching ? selection.excludedIds : [],
        includedIds: selection.isAllMatching ? [] : selection.includedIds,
        idempotencyKey: crypto.randomUUID(),
      }),
    onSuccess: ({ job }) => {
      setJobId(job.id);
      selection.clear();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Poll while a job runs. Polling rather than SSE: one less thing to break behind a
  // proxy, and it degrades gracefully when the connection is slow.
  const { data: jobData } = useQuery({
    queryKey: ["bulk-job", jobId],
    queryFn: () => fetchBulkJob(jobId!),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const status = query.state.data?.job.status;
      return status === "queued" || status === "running" ? 700 : false;
    },
  });

  const job = jobData?.job ?? null;

  useEffect(() => {
    if (!job || job.status === "queued" || job.status === "running") return;
    queryClient.invalidateQueries({ queryKey: ["queue"] });
  }, [job?.status, job, queryClient]);

  /* ------------------------------------------------------- selection over exclusions */

  function submitBulk(action: "approve" | "reject") {
    // "Select all matching" sends the filter. An explicit tick-list sends its ids, which
    // is bounded by what a human can click.
    if (!selection.isAllMatching && selection.includedIds.length === 0) return;
    bulk.mutate(action);
  }

  const pageIds = rows.map((r) => r.publicId);
  const selectedOnPage = pageIds.filter((id) => selection.isSelected(id)).length;
  const lastPage = Math.max(1, Math.ceil(total / params.pageSize));
  const beyondEnd = total > 0 && params.page > lastPage;

  const hasFilters =
    Boolean(params.q || params.type || params.minRating || params.from || params.to || params.hasLink) ||
    params.status !== "pending";

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Review queue</h1>
          <p className="text-sm text-muted-foreground">
            {formatCount(total)} submission{total === 1 ? "" : "s"} match the current filter.
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <FilterBar
          params={params}
          counts={data?.statusCounts}
          onChange={update}
          onClear={reset}
        />

        {job && <BulkProgress job={job} onDismiss={() => setJobId(null)} />}

        {canReview && (
          <SelectionBar
            selectedCount={selection.count}
            pageCount={rows.length}
            totalMatching={total}
            isAllMatching={selection.isAllMatching}
            canEscalate={selectedOnPage === rows.length && rows.length > 0 && total > rows.length}
            onSelectAllMatching={selection.selectAllMatching}
            onClear={selection.clear}
            onAct={submitBulk}
            busy={bulk.isPending}
          />
        )}

        {error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <p className="font-medium">Could not load the queue</p>
            <p className="max-w-sm text-sm text-muted-foreground">{(error as Error).message}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : isPending ? (
          <QueueTableSkeleton canReview={canReview} />
        ) : beyondEnd ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <p className="font-medium">That page is past the end of the list</p>
            <p className="text-sm text-muted-foreground">
              There {lastPage === 1 ? "is" : "are"} only {formatCount(lastPage)} page
              {lastPage === 1 ? "" : "s"} for this filter.
            </p>
            <Button variant="outline" size="sm" onClick={() => update({ page: 1 })}>
              Back to page 1
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState filtered={hasFilters} onClear={reset} />
        ) : (
          <>
          <QueueCards
            rows={rows}
            isSelected={selection.isSelected}
            onToggle={selection.toggle}
            onOpen={setOpenId}
            onDecide={(id, decision) => decide.mutate({ id, decision })}
            canReview={canReview}
            pendingIds={pendingIds}
            faded={isFetching && !isPending}
          />
          <QueueTable
            rows={rows}
            sort={params.sort}
            order={params.order}
            onSort={(sort: Sort) =>
              update({ sort, order: params.sort === sort && params.order === "desc" ? "asc" : "desc" })
            }
            isSelected={selection.isSelected}
            onToggle={selection.toggle}
            onTogglePage={(selected) => selection.setPage(pageIds, selected)}
            allPageSelected={rows.length > 0 && selectedOnPage === rows.length}
            somePageSelected={selectedOnPage > 0}
            onOpen={setOpenId}
            onDecide={(id, decision) => decide.mutate({ id, decision })}
            canReview={canReview}
            pendingIds={pendingIds}
            faded={isFetching && !isPending}
          />
          </>
        )}

        {rows.length > 0 && !beyondEnd && (
          <Pagination
            page={params.page}
            pageSize={params.pageSize}
            total={total}
            onPage={(page) => update({ page })}
            disabled={isFetching}
          />
        )}
      </div>

      <DetailSheet
        publicId={openId}
        onClose={() => setOpenId(null)}
        onDecide={(id, decision) => decide.mutate({ id, decision })}
        canReview={canReview}
        busy={decide.isPending}
      />
    </div>
  );
}
