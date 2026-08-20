"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * Debounced search for the approved gallery.
 *
 * This was previously a plain <form>, which meant pressing Enter and a full navigation.
 * Now it updates the URL 300ms after typing stops. The URL stays the source of truth, so
 * the result is still shareable and the back button still works — but it no longer costs
 * a round trip per keystroke, which matters on a slow connection.
 */
export function ApprovedSearch() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";

  const [value, setValue] = useState(urlQuery);
  const [syncedQuery, setSyncedQuery] = useState(urlQuery);
  const [isPending, startTransition] = useTransition();

  // Keep in step when the URL changes from elsewhere (back button, cleared search).
  // Adjusted during render rather than in an effect: an effect would render once with
  // the stale value first, making the input visibly flicker back.
  if (syncedQuery !== urlQuery) {
    setSyncedQuery(urlQuery);
    setValue(urlQuery);
  }

  useEffect(() => {
    if (value === urlQuery) return;

    const timer = setTimeout(() => {
      const next = new URLSearchParams(searchParams.toString());
      if (value) next.set("q", value);
      else next.delete("q");
      // A new search always starts at page 1.
      next.delete("page");

      startTransition(() => {
        router.replace(`/approved?${next.toString()}`, { scroll: false });
      });
    }, 300);

    return () => clearTimeout(timer);
    // searchParams/router identities change per render; depending on them would restart
    // the timer on every keystroke's re-render and the debounce would never fire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, urlQuery]);

  return (
    <div className="relative w-full sm:w-72">
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search testimonials…"
        className="pl-8 pr-8"
        aria-label="Search approved testimonials"
      />
      {isPending && (
        <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      )}
    </div>
  );
}
