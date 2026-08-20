import Link from "next/link";
import { getRole } from "@/server/auth/guards";
import { RoleSwitcher } from "./RoleSwitcher";

export async function AppHeader() {
  const role = await getRole();

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-3 sm:gap-6 sm:px-4">
        <Link href={role === "reviewer" ? "/queue" : "/approved"} className="flex shrink-0 items-center gap-2 whitespace-nowrap font-semibold">
          <span className="grid size-6 place-items-center rounded bg-primary text-primary-foreground text-xs">PD</span>
          Proof Desk
        </Link>

        <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto text-sm [scrollbar-width:none] sm:gap-1">
          {role === "reviewer" && (
            <Link href="/queue" className="whitespace-nowrap rounded px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground sm:px-3">
              Review queue
            </Link>
          )}
          <Link href="/approved" className="whitespace-nowrap rounded px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground sm:px-3">
            Approved
          </Link>
          <Link href="/submit" className="whitespace-nowrap rounded px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground sm:px-3">
            Submit
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground lg:inline">
            Signed in as <strong className="font-medium text-foreground capitalize">{role}</strong>
          </span>
          <RoleSwitcher role={role} />
        </div>
      </div>
    </header>
  );
}
