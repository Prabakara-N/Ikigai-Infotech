/** Types shared by the server routes and the browser. Kept free of server imports. */

export type Role = "reviewer" | "viewer";
export type Status = "pending" | "approved" | "rejected";
export type SubmissionType = "written" | "video" | "social" | "review_site";
export type Sort = "submitted_at" | "rating" | "customer_name";

export interface SubmissionRow {
  publicId: string;
  customerName: string;
  customerEmail?: string;
  company: string | null;
  jobTitle: string | null;
  rating: number;
  bodyPreview: string;
  truncated: boolean;
  type: SubmissionType;
  sourceUrl: string | null;
  sourceSite: string | null;
  status: Status;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

export interface QueuePage {
  rows: SubmissionRow[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  total?: number;
  statusCounts?: Record<Status, number>;
}

export interface BulkJob {
  id: string;
  action: "approve" | "reject";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  totalCount: number;
  processedCount: number;
  skippedCount: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface SubmissionEvent {
  action: string;
  fromStatus: Status | null;
  toStatus: Status;
  actor: string;
  note: string | null;
  createdAt: string;
  bulkActionId: number | null;
}

export interface SubmissionDetail extends Omit<SubmissionRow, "bodyPreview" | "truncated"> {
  body: string;
  reviewNote: string | null;
  events: SubmissionEvent[];
}

export const TYPE_LABELS: Record<SubmissionType, string> = {
  written: "Written",
  video: "Video",
  social: "Social post",
  review_site: "Review site",
};

export const STATUS_LABELS: Record<Status, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};
