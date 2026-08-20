import Link from "next/link";
import { getRole } from "@/server/auth/guards";
import { listSubmissions, countSubmissions } from "@/server/repos/submissions";
import { parseQueueQuery } from "@/server/validation/filters";
import { StarRating, TypeBadge, formatDate } from "@/components/queue/bits";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { ApprovedSearch } from "./ApprovedSearch";
import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Approved testimonials · Proof Desk" };

const PAGE_SIZE = 24;

/**
 * The viewer's screen: approved testimonials only, and nothing that changes anything.
 *
 * Note the scoping is not done here — `listSubmissions` receives the role and the query
 * builder forces `status = 'approved'` for a viewer. A reviewer visiting this page sees
 * the same approved-only list, so there is one rule, enforced in one place.
 */
export default async function ApprovedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await searchParams;
  const role = await getRole();

  const params = new URLSearchParams();
  const q = typeof resolved.q === "string" ? resolved.q : "";
  const page = Number(resolved.page) > 0 ? Number(resolved.page) : 1;
  if (q) params.set("q", q);
  params.set("status", "approved");
  params.set("page", String(page));
  params.set("pageSize", String(PAGE_SIZE));

  const query = parseQueueQuery(params);
  const [{ rows }, total] = await Promise.all([
    listSubmissions(query, role),
    countSubmissions(query, role),
  ]);

  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const linkTo = (next: number) =>
    `/approved?${new URLSearchParams({ ...(q ? { q } : {}), page: String(next) })}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Approved testimonials</h1>
          <p className="mt-1 text-muted-foreground">
            {formatCount(total)} testimonial{total === 1 ? "" : "s"} cleared for use in
            decks, campaigns and the website.
          </p>
        </div>

        <ApprovedSearch />
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border bg-card px-6 py-20 text-center">
          <p className="font-medium">
            {q ? `Nothing matches “${q}”` : "No approved testimonials yet"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q ? "Try a different word or clear the search." : "Approved testimonials will appear here."}
          </p>
          {q && (
            <Link href="/approved" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-4")}>
              Clear search
            </Link>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => (
            <Card key={row.publicId} className="flex flex-col">
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <StarRating value={row.rating} />
                  <TypeBadge type={row.type} />
                </div>

                <blockquote className="flex-1 text-sm leading-relaxed">
                  “{row.bodyPreview}{row.truncated && "…"}”
                </blockquote>

                <footer className="border-t pt-3">
                  <p className="text-sm font-medium">{row.customerName}</p>
                  <p className="text-xs text-muted-foreground">
                    {[row.jobTitle, row.company].filter(Boolean).join(" · ") || "—"}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">{formatDate(row.submittedAt)}</span>
                    {row.sourceUrl && (
                      <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                        Source <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                </footer>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {lastPage > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3 text-sm">
          {/* Rendered as links, not buttons, so paging works without JavaScript. */}
          <PageLink href={linkTo(page - 1)} disabled={page <= 1}>Previous</PageLink>
          <span className="text-muted-foreground">
            Page {formatCount(page)} of {formatCount(lastPage)}
          </span>
          <PageLink href={linkTo(page + 1)} disabled={page >= lastPage}>Next</PageLink>
        </div>
      )}
    </div>
  );
}

function PageLink({
  href, disabled, children,
}: {
  href: string; disabled: boolean; children: React.ReactNode;
}) {
  const classes = cn(buttonVariants({ variant: "outline", size: "sm" }));
  if (disabled) {
    return <span className={cn(classes, "pointer-events-none opacity-50")} aria-disabled>{children}</span>;
  }
  return <Link href={href} className={classes}>{children}</Link>;
}
