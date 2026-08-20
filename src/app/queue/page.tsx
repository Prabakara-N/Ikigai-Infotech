import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getRole } from "@/server/auth/guards";
import { listSubmissions, countSubmissions, statusCounts } from "@/server/repos/submissions";
import { parseQueueQuery } from "@/server/validation/filters";
import { QueueView } from "@/components/queue/QueueView";
import { QueueTableSkeleton } from "@/components/queue/QueueTable";
import { readParams, DEFAULT_PARAMS } from "@/lib/queueParams";
import type { Status } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review queue · Proof Desk" };

/**
 * The queue is rendered on the server for the first paint.
 *
 * The alternative — ship an empty table and fetch on mount — costs an extra round trip
 * before anything is readable, which is precisely the case the "slow network" test
 * exercises. The client takes over from here via TanStack Query.
 */
async function Queue({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const role = await getRole();

  // A viewer has no queue: everything they may see lives on the approved page.
  if (role !== "reviewer") redirect("/approved");

  const flat = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") flat.set(key, value);
  }
  if (!flat.has("status")) flat.set("status", DEFAULT_PARAMS.status as Status);

  // Invalid query strings fall back to defaults rather than throwing a 500 at someone
  // who hand-edited the URL.
  let query;
  try {
    query = parseQueueQuery(flat);
  } catch {
    query = parseQueueQuery(new URLSearchParams({ status: "pending" }));
  }

  const [page, total, counts] = await Promise.all([
    listSubmissions(query, role),
    countSubmissions(query, role),
    statusCounts(query, role),
  ]);

  return (
    <QueueView
      role={role}
      initialParams={readParams(flat)}
      initialData={{
        rows: page.rows,
        page: query.page,
        pageSize: query.pageSize,
        hasMore: page.hasMore,
        total,
        statusCounts: counts as Record<Status, number>,
      }}
    />
  );
}

export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await searchParams;
  return (
    <Suspense fallback={<div className="mx-auto max-w-[1400px] px-4 py-6"><QueueTableSkeleton canReview /></div>}>
      <Queue searchParams={resolved} />
    </Suspense>
  );
}
