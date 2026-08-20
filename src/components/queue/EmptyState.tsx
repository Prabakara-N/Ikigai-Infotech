import { SearchX, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Two genuinely different empty states.
 *
 * "Nothing matches your filter" and "there is nothing here at all" call for different
 * responses from the reviewer, so they are not the same screen. The brief says they will
 * "filter until nothing is left", which lands squarely on the first one.
 */
export function EmptyState({
  filtered,
  onClear,
}: {
  filtered: boolean;
  onClear: () => void;
}) {
  const Icon = filtered ? SearchX : Inbox;

  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
      <div className="grid size-11 place-items-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" aria-hidden />
      </div>
      <div className="space-y-1">
        <p className="font-medium">
          {filtered ? "No submissions match these filters" : "No submissions yet"}
        </p>
        <p className="max-w-sm text-sm text-muted-foreground">
          {filtered
            ? "Try widening the date range, clearing the search, or switching status tab."
            : "Testimonials submitted through the public form will appear here."}
        </p>
      </div>
      {filtered && (
        <Button variant="outline" size="sm" onClick={onClear} className="mt-1">
          Clear all filters
        </Button>
      )}
    </div>
  );
}
