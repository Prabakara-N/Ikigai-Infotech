"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * Two-mode selection.
 *
 *  explicit     — the reviewer ticked specific rows. We know every id.
 *  all_matching — the reviewer chose "select everything matching this filter". We do NOT
 *                 enumerate those ids: there may be tens of thousands, and shipping them
 *                 to the browser and back is exactly the thing to avoid. We track only
 *                 the handful they subsequently unticked.
 *
 * The distinction is what lets a bulk action be expressed as a filter plus a short
 * exclusion list, no matter how many rows it covers.
 */
export type SelectionMode = "explicit" | "all_matching";

export interface SelectionState {
  mode: SelectionMode;
  /** ids ticked, in explicit mode */
  included: Set<string>;
  /** ids unticked, in all_matching mode */
  excluded: Set<string>;
}

const EMPTY: SelectionState = { mode: "explicit", included: new Set(), excluded: new Set() };

export function useSelection(totalMatching: number) {
  const [state, setState] = useState<SelectionState>(EMPTY);

  const clear = useCallback(() => setState({ mode: "explicit", included: new Set(), excluded: new Set() }), []);

  const isSelected = useCallback(
    (id: string) =>
      state.mode === "explicit" ? state.included.has(id) : !state.excluded.has(id),
    [state],
  );

  const toggle = useCallback((id: string) => {
    setState((prev) => {
      if (prev.mode === "explicit") {
        const included = new Set(prev.included);
        if (included.has(id)) included.delete(id);
        else included.add(id);
        return { ...prev, included };
      }
      const excluded = new Set(prev.excluded);
      if (excluded.has(id)) excluded.delete(id);
      else excluded.add(id);
      return { ...prev, excluded };
    });
  }, []);

  /** Header checkbox: select or clear every row currently on screen. */
  const setPage = useCallback((ids: string[], selected: boolean) => {
    setState((prev) => {
      if (prev.mode === "explicit") {
        const included = new Set(prev.included);
        for (const id of ids) {
          if (selected) included.add(id);
          else included.delete(id);
        }
        return { ...prev, included };
      }
      const excluded = new Set(prev.excluded);
      for (const id of ids) {
        if (selected) excluded.delete(id);
        else excluded.add(id);
      }
      return { ...prev, excluded };
    });
  }, []);

  /** Escalate from "this page" to "everything matching the filter". */
  const selectAllMatching = useCallback(() => {
    setState({ mode: "all_matching", included: new Set(), excluded: new Set() });
  }, []);

  const count = useMemo(() => {
    if (state.mode === "explicit") return state.included.size;
    return Math.max(totalMatching - state.excluded.size, 0);
  }, [state, totalMatching]);

  return {
    state,
    count,
    isSelected,
    toggle,
    setPage,
    selectAllMatching,
    clear,
    isAllMatching: state.mode === "all_matching",
    excludedIds: useMemo(() => Array.from(state.excluded), [state.excluded]),
    includedIds: useMemo(() => Array.from(state.included), [state.included]),
  };
}
