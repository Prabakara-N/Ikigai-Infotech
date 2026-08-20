import "dotenv/config";
import { faker } from "@faker-js/faker";
import { ulid } from "ulid";
import mysql from "mysql2/promise";

/**
 * Seeds fake submissions.
 *   npm run seed                  -> 20,000 rows (default)
 *   npm run seed -- --count 200000 -> the 10x dataset used for the scaling numbers
 *
 * faker is seeded with a fixed value so every run produces the same data.
 */

const BATCH = 1_000;

type Type = "written" | "video" | "social" | "review_site";
type Status = "pending" | "approved" | "rejected";

// Weighted so the queue looks like a real backlog: mostly pending, a decided tail.
const STATUS_WEIGHTS: Array<[Status, number]> = [
  ["pending", 60],
  ["approved", 25],
  ["rejected", 15],
];
const TYPE_WEIGHTS: Array<[Type, number]> = [
  ["written", 55],
  ["social", 20],
  ["review_site", 15],
  ["video", 10],
];
// Real testimonials skew high; a flat 1-5 spread would make rating filters meaningless.
const RATING_WEIGHTS: Array<[number, number]> = [
  [5, 45],
  [4, 30],
  [3, 15],
  [2, 7],
  [1, 3],
];

function weighted<T>(pairs: Array<[T, number]>): T {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = faker.number.float({ min: 0, max: total });
  for (const [value, w] of pairs) {
    if ((r -= w) <= 0) return value;
  }
  return pairs[pairs.length - 1][0];
}

const REVIEW_SITES = ["g2", "capterra", "trustradius", "trustpilot"];
const SOCIAL_SITES = ["linkedin", "x", "threads"];

function sourceFor(type: Type): { url: string | null; site: string | null } {
  switch (type) {
    case "written":
      return { url: null, site: null };
    case "video":
      return { url: `https://www.loom.com/share/${faker.string.alphanumeric(32)}`, site: "loom" };
    case "social": {
      const site = faker.helpers.arrayElement(SOCIAL_SITES);
      return { url: `https://${site}.com/${faker.internet.username()}/post/${faker.string.numeric(10)}`, site };
    }
    case "review_site": {
      const site = faker.helpers.arrayElement(REVIEW_SITES);
      return { url: `https://www.${site}.com/products/high-advocacy/reviews/${faker.string.numeric(7)}`, site };
    }
  }
}

/** MySQL DATETIME(3) literal. */
function dt(d: Date): string {
  return d.toISOString().slice(0, 23).replace("T", " ");
}

/**
 * Realistic testimonial prose rather than lorem ipsum. This matters for more than looks:
 * FULLTEXT search over lorem returns nothing for any word a human would actually type,
 * which makes the search feature look broken when it is working perfectly.
 */
const OPENERS_POSITIVE = [
  "We switched over last quarter and haven't looked back.",
  "Honestly one of the smoothest rollouts we've had.",
  "This has become part of our daily workflow.",
  "I was sceptical at first, but the results speak for themselves.",
  "Our team adopted it in a single afternoon.",
  "It solved a problem we'd been working around for years.",
];
const OPENERS_NEGATIVE = [
  "It does the job, though the setup took longer than expected.",
  "Solid product, but a few rough edges remain.",
  "Mixed experience overall.",
  "There is real potential here, but it isn't there yet.",
  "Support was helpful, the product less so.",
];
const MIDDLES = [
  "The onboarding was seamless and the support team responded within minutes.",
  "Reporting is clear enough that our leadership actually reads it now.",
  "Integration with our existing stack took less than a day.",
  "The dashboard gives us visibility we simply didn't have before.",
  "Customer support has been genuinely responsive every single time.",
  "The API documentation is thorough and the examples actually run.",
  "Performance has been reliable even during our busiest periods.",
  "It replaced three separate tools we were paying for.",
  "The learning curve was much gentler than competing products.",
  "Automation removed a recurring manual task from our week.",
  "Pricing is transparent, which is rarer than it should be.",
  "Migration of our historical data went through without a single issue.",
];
const OUTCOMES = [
  "We've cut our reporting time roughly in half.",
  "Our response times improved noticeably within the first month.",
  "It saves our team several hours every week.",
  "Adoption across the wider company happened faster than planned.",
  "We renewed early because the value was obvious.",
  "It paid for itself within the first quarter.",
];
const CLOSERS = [
  "Would recommend to any team facing the same problem.",
  "Happy to talk to anyone considering it.",
  "Genuinely glad we made the switch.",
  "Looking forward to what ships next.",
];

function testimonialBody(rating: number): string {
  const positive = rating >= 4;
  const parts: string[] = [
    faker.helpers.arrayElement(positive ? OPENERS_POSITIVE : OPENERS_NEGATIVE),
    ...faker.helpers.arrayElements(MIDDLES, positive ? faker.number.int({ min: 1, max: 3 }) : 1),
  ];
  if (positive) parts.push(faker.helpers.arrayElement(OUTCOMES));
  if (positive && faker.datatype.boolean(0.5)) parts.push(faker.helpers.arrayElement(CLOSERS));
  return parts.join(" ");
}

type Row = (string | number | null)[];

function makeRow(now: number): Row {
  const status = weighted(STATUS_WEIGHTS);
  const type = weighted(TYPE_WEIGHTS);
  const rating = weighted(RATING_WEIGHTS);
  const { url, site } = sourceFor(type);

  // Spread over ~18 months so date filters and date sorting actually do something.
  const submittedAt = new Date(now - faker.number.int({ min: 0, max: 550 }) * 86_400_000);
  const decided = status !== "pending";
  // A decision always happens after the submission, never before.
  const reviewedAt = decided
    ? new Date(Math.min(now, submittedAt.getTime() + faker.number.int({ min: 1, max: 240 }) * 3_600_000))
    : null;

  return [
    ulid(),
    faker.person.fullName(),
    faker.internet.email().toLowerCase(),
    // Some submissions genuinely lack company/title — exercises null rendering.
    faker.datatype.boolean(0.9) ? faker.company.name() : null,
    faker.datatype.boolean(0.85) ? faker.person.jobTitle() : null,
    rating,
    testimonialBody(rating),
    type,
    url,
    site,
    status,
    decided && faker.datatype.boolean(0.3)
      ? faker.helpers.arrayElement(["Great fit for the website.", "Needs legal sign-off.", "Duplicate of an earlier note.", "Approved for the Q3 deck.", "No usable permission on file."])
      : null,
    dt(submittedAt),
    reviewedAt ? dt(reviewedAt) : null,
    decided ? "reviewer" : null,
  ];
}

/**
 * Rows that exist purely to prove escaping, encoding and validation hold.
 * The brief says they will test "invalid, long, and unexpected input" — these make
 * that testable without having to submit anything by hand.
 */
function adversarialRows(now: number): Row[] {
  const base = (over: Partial<Record<string, unknown>> = {}) => over;
  void base;
  const mk = (
    name: string,
    company: string | null,
    body: string,
    extra: Partial<{ email: string; rating: number; type: Type }> = {},
  ): Row => {
    const type = extra.type ?? "written";
    const { url, site } = sourceFor(type);
    return [
      ulid(),
      name,
      extra.email ?? faker.internet.email().toLowerCase(),
      company,
      "QA Fixture",
      extra.rating ?? 5,
      body,
      type,
      url,
      site,
      "pending",
      null,
      dt(new Date(now - faker.number.int({ min: 0, max: 30 }) * 86_400_000)),
      null,
      null,
    ];
  };

  const shared = "repeat.customer@example.com";
  return [
    mk("Ada Lovelace", "<script>alert('xss')</script>", "Body is fine; the company name is hostile."),
    mk("Robert'); DROP TABLE submissions;--", "Bobby Tables Inc", "Classic injection attempt in the name field."),
    mk("O'Brien \"The Quote\" D'Angelo", "O'Reilly & Sons", "Quotes and ampersands: ' \" ` & < > \\ %"),
    mk("日本語のお客様", "株式会社テスト", "これは日本語のテスティモニアルです。絵文字も: 🎉🚀😀"),
    mk("مرحبا بالعالم", "شركة الاختبار", "نص عربي من اليمين إلى اليسار للاختبار."),
    mk("Zoë Ångström-Þórsdóttir", "Ærø FF Ligatures", "Diacritics, ligatures and combining marks: é è ê ë ē ė ę"),
    mk("Maximilian Longbody", "Verbose Corp", Array.from({ length: 60 }, () => faker.helpers.arrayElement(MIDDLES)).join(" ").slice(0, 4_900)),
    mk("Minimal Min", null, "ok"),
    mk("Repeat Customer", "Loyal Co", "First of several from the same email.", { email: shared }),
    mk("Repeat Customer", "Loyal Co", "Second from the same email.", { email: shared, rating: 3 }),
    mk("Repeat Customer", "Loyal Co", "Third from the same email.", { email: shared, rating: 1 }),
    mk("Vid Eo", "Streamy", "Has a very long URL.", { type: "video" }),
    mk("Null Company", null, "No company, no title, low rating.", { rating: 1 }),
    mk("Whitespace   Wanda", "   Padded   Co   ", "   leading and trailing whitespace   "),
    mk("Emoji Only", "🎉🎉🎉", "🚀🚀🚀"),
  ];
}

const COLUMNS = `(public_id, customer_name, customer_email, company, job_title, rating, body,
  type, source_url, source_site, status, review_note, submitted_at, reviewed_at, reviewed_by)`;

async function main() {
  const argv = process.argv;
  const countIdx = argv.indexOf("--count");
  const target = countIdx > -1 ? Number(argv[countIdx + 1]) : 20_000;
  if (!Number.isFinite(target) || target < 1) throw new Error("--count must be a positive number");

  const url = argv.includes("--test") ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set (see .env.example)");

  faker.seed(42);
  const conn = await mysql.createConnection({ uri: url, charset: "utf8mb4" });

  const [[before]] = await conn.query<mysql.RowDataPacket[]>("SELECT COUNT(*) c FROM submissions");
  if (before.c > 0) {
    console.log(`  clearing ${before.c} existing submissions ...`);
    // TRUNCATE is blocked by the FKs; DELETE cascades to events/notifications.
    await conn.query("DELETE FROM submissions");
    await conn.query("ALTER TABLE submissions AUTO_INCREMENT = 1");
  }

  const started = Date.now();
  const now = Date.now();
  let inserted = 0;

  const flush = async (rows: Row[]) => {
    if (!rows.length) return;
    const placeholders = rows.map(() => `(${new Array(15).fill("?").join(",")})`).join(",");
    await conn.query(
      `INSERT INTO submissions ${COLUMNS} VALUES ${placeholders}`,
      rows.flat(),
    );
    inserted += rows.length;
    process.stdout.write(`\r  inserted ${inserted}/${target} ...`);
  };

  let batch: Row[] = [];
  for (let i = 0; i < target; i++) {
    batch.push(makeRow(now));
    if (batch.length >= BATCH) {
      await flush(batch);
      batch = [];
    }
  }
  await flush(batch);

  const extras = adversarialRows(now);
  await flush(extras);

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\n  done: ${inserted} rows (${target} generated + ${extras.length} QA fixtures) in ${seconds}s`);

  const [dist] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT status, COUNT(*) c FROM submissions GROUP BY status ORDER BY c DESC",
  );
  console.table(dist.map((r) => ({ status: r.status, count: r.c })));

  await conn.end();
}

main().catch((err) => {
  console.error("\nSeed failed:", err.message);
  process.exit(1);
});
