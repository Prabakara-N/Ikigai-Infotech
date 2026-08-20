import { beforeEach, describe, expect, it } from "vitest";
import { buildFilterSql } from "@/server/repos/filterSql";
import { listSubmissions, getSubmission } from "@/server/repos/submissions";
import { parseQueueQuery } from "@/server/validation/filters";
import { encodeSession, decodeSession } from "@/server/auth/session";
import { insertSubmissions, resetDatabase } from "./helpers";

describe("viewer scoping", () => {
  beforeEach(async () => {
    await resetDatabase();
    await insertSubmissions([
      { status: "pending", name: "Pending Percy" },
      { status: "approved", name: "Approved Ava" },
      { status: "rejected", name: "Rejected Rex" },
    ]);
  });

  it("forces approved-only for a viewer even when they ask for pending", async () => {
    // The brief says they will call the API directly with the viewer's session, so the
    // status filter must be overwritten server-side, not merely defaulted.
    const query = parseQueueQuery(new URLSearchParams({ status: "pending" }));
    const { rows } = await listSubmissions(query, "viewer");

    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("approved");
  });

  it("never includes the customer's email in a viewer payload", async () => {
    const query = parseQueueQuery(new URLSearchParams());
    const asViewer = await listSubmissions(query, "viewer");
    const asReviewer = await listSubmissions(
      parseQueueQuery(new URLSearchParams({ status: "approved" })),
      "reviewer",
    );

    expect(asViewer.rows[0]).not.toHaveProperty("customerEmail");
    expect(asReviewer.rows[0]).toHaveProperty("customerEmail");
  });

  it("hides a pending submission from a viewer fetching it by id", async () => {
    const [pendingId] = await insertSubmissions([{ status: "pending", name: "Hidden" }]);

    expect(await getSubmission(pendingId, "viewer")).toBeNull();
    expect(await getSubmission(pendingId, "reviewer")).not.toBeNull();
  });

  it("pins the status predicate for viewers regardless of requested filter", () => {
    const { where, params } = buildFilterSql({ status: "rejected" }, "viewer");
    expect(where).toContain("s.status = ?");
    expect(params[0]).toBe("approved");
  });
});

describe("session cookie", () => {
  it("round-trips a signed role", () => {
    expect(decodeSession(encodeSession("reviewer"))).toBe("reviewer");
  });

  it("rejects a tampered payload", () => {
    // Someone editing the cookie in devtools to promote themselves.
    const forged = Buffer.from(JSON.stringify({ role: "reviewer" })).toString("base64url");
    const stolen = encodeSession("viewer").split(".")[1];

    expect(decodeSession(`${forged}.${stolen}`)).toBeNull();
    expect(decodeSession("garbage")).toBeNull();
    expect(decodeSession(undefined)).toBeNull();
  });
});
