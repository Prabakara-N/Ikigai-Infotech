import { ulid } from "ulid";
import { query } from "@/server/db/client";

export interface SeedRow {
  status?: "pending" | "approved" | "rejected";
  type?: "written" | "video" | "social" | "review_site";
  rating?: number;
  body?: string;
  email?: string;
  name?: string;
}

/** Wipes the test schema. Cascades clear events and notifications. */
export async function resetDatabase() {
  await query("DELETE FROM bulk_actions");
  await query("DELETE FROM submissions");
  await query("ALTER TABLE submissions AUTO_INCREMENT = 1");
}

export async function insertSubmissions(rows: SeedRow[]): Promise<string[]> {
  const ids: string[] = [];
  for (const row of rows) {
    const publicId = ulid();
    ids.push(publicId);
    const type = row.type ?? "written";
    await query(
      `INSERT INTO submissions
         (public_id, customer_name, customer_email, company, rating, body, type,
          source_url, status, submitted_at)
       VALUES (?, ?, ?, 'Acme', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3))`,
      [
        publicId,
        row.name ?? "Test Person",
        row.email ?? "test@example.com",
        row.rating ?? 5,
        row.body ?? "A perfectly ordinary testimonial about onboarding.",
        type,
        type === "written" ? null : "https://example.com/post/1",
        row.status ?? "pending",
      ],
    );
  }
  return ids;
}

export async function statusOf(publicId: string): Promise<string> {
  const rows = await query<{ status: string }>(
    "SELECT status FROM submissions WHERE public_id = ?",
    [publicId],
  );
  return rows[0]?.status;
}

export async function countRows(table: string): Promise<number> {
  const rows = await query<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`);
  return Number(rows[0].c);
}
