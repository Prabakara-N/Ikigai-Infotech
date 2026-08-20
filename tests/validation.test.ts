import { describe, expect, it } from "vitest";
import { submissionInputSchema } from "@/server/validation/submission";
import { parseQueueQuery, sortColumn } from "@/server/validation/filters";

const valid = {
  customerName: "Grace Hopper",
  customerEmail: "grace@example.com",
  rating: 5,
  body: "The debugging tools alone saved our team hours every week.",
  type: "written" as const,
};

describe("public submission validation", () => {
  it("accepts a well-formed submission", () => {
    expect(submissionInputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects a non-written testimonial with no link", () => {
    const result = submissionInputSchema.safeParse({ ...valid, type: "video" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(["sourceUrl"]);
  });

  it("rejects javascript: and data: URLs", () => {
    // These would otherwise be stored and later rendered into an anchor on a public page.
    for (const sourceUrl of ["javascript:alert(1)", "data:text/html,<script>x</script>"]) {
      const result = submissionInputSchema.safeParse({ ...valid, type: "video", sourceUrl });
      expect(result.success, sourceUrl).toBe(false);
    }
    expect(
      submissionInputSchema.safeParse({
        ...valid, type: "video", sourceUrl: "https://loom.com/share/abc",
      }).success,
    ).toBe(true);
  });

  it("rejects out-of-range and non-numeric ratings", () => {
    for (const rating of [0, 6, -1, "five"]) {
      expect(submissionInputSchema.safeParse({ ...valid, rating }).success, String(rating)).toBe(false);
    }
  });

  it("rejects an oversized body and unknown fields", () => {
    expect(submissionInputSchema.safeParse({ ...valid, body: "x".repeat(5001) }).success).toBe(false);
    // .strict() — an attacker cannot smuggle extra columns through the form.
    expect(submissionInputSchema.safeParse({ ...valid, isAdmin: true }).success).toBe(false);
  });

  it("keeps unicode intact rather than stripping it", () => {
    const body = "これは素晴らしい 🎉 مرحبا";
    const result = submissionInputSchema.safeParse({ ...valid, body: `${body} and more text here` });
    expect(result.success).toBe(true);
    expect(result.data?.body).toContain("🎉");
  });
});

describe("queue query validation", () => {
  it("only allows whitelisted sort columns", () => {
    // Nothing user-supplied may reach ORDER BY.
    expect(() => parseQueueQuery(new URLSearchParams({ sort: "body; DROP TABLE submissions" }))).toThrow();
    expect(sortColumn("rating")).toBe("s.rating");
  });

  it("caps page size so a client cannot ask for the whole table", () => {
    expect(() => parseQueueQuery(new URLSearchParams({ pageSize: "100000" }))).toThrow();
    expect(parseQueueQuery(new URLSearchParams({ pageSize: "100" })).pageSize).toBe(100);
  });

  it("falls back to defaults for absent parameters", () => {
    const query = parseQueueQuery(new URLSearchParams());
    expect(query.sort).toBe("submitted_at");
    expect(query.order).toBe("desc");
    expect(query.page).toBe(1);
  });
});
