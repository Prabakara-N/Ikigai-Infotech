"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  DEFAULT_PARAMS, FILTER_KEYS, readParams, toSearchParams, type QueueParams,
} from "./queueParams";

export { DEFAULT_PARAMS, filterOnly, readParams, toSearchParams } from "./queueParams";
export type { QueueParams } from "./queueParams";

/**
 * Updates the address bar without a server navigation.
 *
 * `router.push` would re-run the server component for every keystroke and filter click.
 * That costs a round trip the client does not need — the rows come from TanStack Query —
 * and while the navigation is pending the browser shows the raw URL in the tab title,
 * which reads as the page flickering. `history.pushState` changes the URL only; Next's
 * `useSearchParams` still observes it, so the rest of the app reacts exactly as before.
 */
function pushUrl(url: string) {
  window.history.pushState(null, "", url);
}

/**
 * Filters live in the URL rather than component state: the back button works, a
 * filtered queue is shareable, and a refresh mid-review does not lose the reviewer's place.
 */
export function useQueueParams() {
  const pathname = usePathname();
  const search = useSearchParams();

  const params = useMemo(() => readParams(new URLSearchParams(search.toString())), [search]);

  const update = useCallback(
    (patch: Partial<QueueParams>) => {
      const next = { ...params, ...patch };

      // Any change to *what* is shown resets paging — otherwise you can end up sitting
      // on page 40 of a result set that now has two pages.
      const changedFilter = FILTER_KEYS.some((key) => key in patch);
      const changedSort = "sort" in patch || "order" in patch || "pageSize" in patch;
      if ((changedFilter || changedSort) && !("page" in patch)) next.page = 1;

      pushUrl(`${pathname}?${toSearchParams(next).toString()}`);
    },
    [params, pathname],
  );

  const reset = useCallback(() => {
    pushUrl(`${pathname}?${toSearchParams(DEFAULT_PARAMS).toString()}`);
  }, [pathname]);

  return { params, update, reset };
}
