import { z } from "zod";
import { TYPES } from "./filters";

/**
 * The public form contract. Shared verbatim by the client form and the API route, so
 * the two can never disagree — but the server is the authority and re-validates
 * everything regardless of what the browser did.
 */

const MAX_URL = 2048;

/**
 * Only http(s). Blocks `javascript:` and `data:` URLs, which would otherwise be stored
 * and later rendered into an anchor on a public marketing page.
 */
const httpUrl = z
  .string()
  .trim()
  .max(MAX_URL, `Link must be at most ${MAX_URL} characters`)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "Link must be a valid http(s) URL");

export const submissionInputSchema = z
  .object({
    customerName: z.string().trim().min(1, "Name is required").max(120, "Name must be at most 120 characters"),
    customerEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(254, "Email must be at most 254 characters"),
    company: z.string().trim().max(160, "Company must be at most 160 characters").optional().or(z.literal("")),
    jobTitle: z.string().trim().max(120, "Job title must be at most 120 characters").optional().or(z.literal("")),
    rating: z.coerce
      .number({ message: "Choose a rating from 1 to 5" })
      .int("Rating must be a whole number")
      .min(1, "Choose a rating from 1 to 5")
      .max(5, "Choose a rating from 1 to 5"),
    body: z
      .string()
      .trim()
      .min(10, "Please write at least 10 characters")
      .max(5000, "Testimonial must be at most 5000 characters"),
    type: z.enum(TYPES, { message: "Choose a testimonial type" }),
    sourceUrl: httpUrl.optional().or(z.literal("")),
    // Bots fill every field they find; humans never see this one.
    website: z.literal("").optional(),
  })
  // A non-written testimonial without a link is not reviewable — mirrors the DB CHECK.
  .refine((data) => data.type === "written" || !!data.sourceUrl, {
    message: "A link is required for video, social and review-site testimonials",
    path: ["sourceUrl"],
  })
  .strict(); // unknown keys are rejected rather than silently ignored

export type SubmissionInput = z.infer<typeof submissionInputSchema>;

const SITE_PATTERNS: Array<[RegExp, string]> = [
  [/g2\.com/i, "g2"],
  [/capterra\./i, "capterra"],
  [/trustradius\./i, "trustradius"],
  [/trustpilot\./i, "trustpilot"],
  [/linkedin\./i, "linkedin"],
  [/(twitter|x)\.com/i, "x"],
  [/youtube\.|youtu\.be/i, "youtube"],
  [/loom\.com/i, "loom"],
  [/vimeo\./i, "vimeo"],
];

/** Best-effort source label, used only for display and filtering. */
export function deriveSourceSite(url: string | null | undefined): string | null {
  if (!url) return null;
  for (const [pattern, name] of SITE_PATTERNS) if (pattern.test(url)) return name;
  try {
    return new URL(url).hostname.replace(/^www\./, "").slice(0, 60);
  } catch {
    return null;
  }
}
