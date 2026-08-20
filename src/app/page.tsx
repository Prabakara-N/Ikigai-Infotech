import { redirect } from "next/navigation";
import { getRole } from "@/server/auth/guards";

/** Land each role on the screen that is actually theirs. */
export default async function Home() {
  redirect((await getRole()) === "reviewer" ? "/queue" : "/approved");
}
