"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { switchRole } from "@/lib/api";
import type { Role } from "@/lib/types";
import { Button } from "@/components/ui/button";

/**
 * "Login" is picking one of two fixed users — the brief rules out real auth.
 * Switching reloads server components so the whole page re-renders under the new role,
 * including anything the server decided not to send.
 */
export function RoleSwitcher({ role }: { role: Role }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function select(next: Role) {
    if (next === role || pending) return;
    switchRole(next).then(() => {
      startTransition(() => {
        router.push(next === "reviewer" ? "/queue" : "/approved");
        router.refresh();
      });
    });
  }

  return (
    <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-1" role="group" aria-label="Switch user">
      {(["reviewer", "viewer"] as const).map((option) => (
        <Button
          key={option}
          size="sm"
          variant={role === option ? "default" : "ghost"}
          className="h-7 px-3 text-xs capitalize"
          aria-pressed={role === option}
          disabled={pending}
          onClick={() => select(option)}
        >
          {option}
        </Button>
      ))}
    </div>
  );
}
