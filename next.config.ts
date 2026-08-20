import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Defaults to Next's standard `.next`. Overridable only because this project was built
   * on a Windows drive mounted into WSL, where a stale OS-level handle can poison the
   * build directory and make the dev server fail to acquire its lockfile. Irrelevant on a
   * native filesystem.
   */
  distDir: process.env.NEXT_DIST_DIR || ".next",
  /**
   * Native filesystem events do not cross the WSL -> Windows drive boundary reliably, so
   * edits under /mnt/... can go unnoticed and the dev server serves stale modules.
   * Polling is slightly more CPU-hungry but makes hot reload dependable.
   * Harmless elsewhere: it only affects `next dev`.
   */
  watchOptions: {
    pollIntervalMs: 1000,
  },
};

export default nextConfig;
