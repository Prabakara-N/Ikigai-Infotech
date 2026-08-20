import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-24 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        That page doesn&apos;t exist. It may have been moved, or the link may be wrong.
      </p>
      <Link href="/" className={cn(buttonVariants())}>Back to Proof Desk</Link>
    </div>
  );
}
