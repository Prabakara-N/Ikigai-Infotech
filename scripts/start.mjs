import { spawn } from "node:child_process";

/**
 * Production entrypoint for a single-service deploy (e.g. Railway free tier).
 *
 * Locally the web server and the worker are two processes (`npm run dev:all`). On a host
 * that only allows one service, this runs both in one container: migrate first, then start
 * the Next.js server and the background worker side by side. If either exits, the whole
 * process exits so the platform restarts a clean pair rather than leaving half of it dead.
 *
 * Under real load you would split these back into two services — noted in the README.
 */

function run(name, command, args) {
  const child = spawn(command, args, { stdio: "inherit", env: process.env });
  child.on("exit", (code, signal) => {
    console.error(`[start] ${name} exited (code=${code} signal=${signal}); shutting down`);
    process.exit(code ?? 1);
  });
  return child;
}

async function migrate() {
  return new Promise((resolve, reject) => {
    console.log("[start] running migrations…");
    const child = spawn("npm", ["run", "migrate"], { stdio: "inherit", env: process.env });
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`migrate failed (code ${code})`)),
    );
  });
}

async function main() {
  await migrate();
  console.log("[start] launching web + worker");
  const web = run("web", "npm", ["run", "start:web"]);
  const worker = run("worker", "npm", ["run", "worker:prod"]);

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      web.kill(sig);
      worker.kill(sig);
      process.exit(0);
    });
  }
}

main().catch((err) => {
  console.error("[start] fatal:", err.message);
  process.exit(1);
});
