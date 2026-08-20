# How AI was actually used

The honest version, as asked.

I built Proof Desk with **Claude (Claude Code)** driving most of the keyboard. It is not
accurate to say AI "helped" — it wrote the large majority of the code in this repository.
What I did was set the constraints, make the architectural calls, and reject the output
that was wrong. Below is what that looked like in practice, including the parts that went
badly.

## Setup around the tool

Nothing exotic. Claude Code in a terminal, with:

- A written plan (`../PLAN.md`) produced *before* any code, which I reviewed and cut down.
  Every implementation block below maps to a numbered item in it.
- Direct access to the running MySQL instance, so schema claims could be checked with
  `EXPLAIN` instead of asserted.
- Headless Chromium for screenshots, so UI claims could be checked by looking rather than
  by hoping.

No custom agents, no MCP servers, no bespoke workflow. The leverage came from insisting on
verification after each step, not from tooling.

## Where it genuinely saved time

- **Scaffolding and boilerplate.** shadcn wiring, the seed script, Zod schemas, the
  repository/service split. Hours, realistically.
- **SQL and DDL.** The migration, including the composite indexes, came out close to right
  first time. I then checked all of it with `EXPLAIN` rather than trusting it.
- **The tedious middle.** Filter bar, pagination, detail sheet, skeletons. Mechanical work
  that is slow by hand and that AI does well.
- **Test scaffolding.** The six bulk-action tests were fast to produce once the invariants
  were stated ("processed == events == notifications").

## Where the first answer was wrong, and I threw it away

This is the more useful list.

- **The bulk action.** The first instinct — mine and the model's — is
  `UPDATE ... WHERE id IN (20000 ids)`. That is the trap the assignment is built around. It
  became "send the filter, not the ids, and process it in chunks in a background worker"
  only because I treated it as the central design problem rather than a feature to
  implement.
- **Over-building the notification outbox.** The first version had exponential backoff,
  `available_at` scheduling and a dead-letter tier. All of it was retry machinery for an
  operation that is a `console.log` and therefore cannot fail. I cut it. What survived is
  the part that matters: the notification row is written in the same transaction as the
  decision. That deletion is in the git history and I think it is one of the better
  decisions in the build.
- **Assuming Radix.** This shadcn version ships **Base UI**. Three separate failures from
  that assumption: `checked="indeterminate"` on Checkbox, `asChild` on Button, `asChild` on
  DialogDescription. All three type-errored immediately, which is the argument for
  TypeScript rather than against the model.
- **`maxPreparedStatementCount`** as a mysql2 pool option. It is a server variable, not a
  driver option. Caught by the typechecker on the first run.
- **Guessing at CSS instead of inspecting it.** Testimonial text refused to wrap. I made
  three speculative fixes (`max-w-0`, `table-fixed`, `whitespace-normal`) before actually
  querying `getComputedStyle` — at which point the real cause was obvious in seconds
  (shadcn's `TableCell` sets `whitespace-nowrap`). The lesson is mine, not the tool's:
  measure before changing.
- **A self-inflicted debugging detour.** Several "the fix didn't work" moments were the dev
  server serving stale modules, because Turbopack's file watcher does not see changes
  reliably across the WSL → Windows drive boundary. I spent real time debugging correct
  code. Fixed by running webpack with polling locally; the shipped `npm run dev` still uses
  the faster default.
- **Lorem ipsum in the seed data.** Technically fine, practically bad: FULLTEXT search over
  lorem returns nothing for any word a human would type, so search looks broken while
  working perfectly. Replaced with composed testimonial prose. I only noticed because I
  ran the search query against the seeded data instead of assuming.
- **A test that tested the wrong thing.** My first end-to-end script clicked
  `button:has-text("Approve")`, which matched the **"Approved" status tab**, not the bulk
  Approve button. A green test asserting nothing is worse than no test.

## The honest summary

AI made me faster at everything mechanical and was actively unhelpful exactly once: when I
accepted a plausible answer without checking it. Every real defect above was caught by a
typechecker, an `EXPLAIN`, a screenshot, or a database query — never by reading the code
and finding it convincing.

The judgement that mattered was subtractive: cutting the retry machinery, cutting Redis,
cutting the live link, keeping the app small. Those were the decisions, and they were mine.
