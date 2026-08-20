import type { BulkJob, QueuePage, SubmissionDetail } from "./types";

/**
 * Thin fetch wrapper. Every call goes through here so error handling is uniform and the
 * UI never has to think about response shapes.
 */
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });

  if (!response.ok) {
    // Prefer the server's message; fall back to something a human can act on.
    const message = await response
      .json()
      .then((b) => b?.error as string | undefined)
      .catch(() => undefined);
    throw new Error(message ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export function fetchQueue(params: URLSearchParams): Promise<QueuePage> {
  return request<QueuePage>(`/api/submissions?${params.toString()}`);
}

export function fetchSubmission(publicId: string): Promise<{ submission: SubmissionDetail }> {
  return request(`/api/submissions/${publicId}`);
}

export function decideSubmission(publicId: string, decision: "approved" | "rejected") {
  return request<{ ok: boolean; unchanged: boolean }>(
    `/api/submissions/${publicId}/decision`,
    { method: "POST", body: JSON.stringify({ decision }) },
  );
}

export function startBulkAction(input: {
  action: "approve" | "reject";
  filter: Record<string, unknown>;
  mode: "all_matching" | "explicit";
  excludedIds: string[];
  includedIds: string[];
  idempotencyKey: string;
}): Promise<{ job: BulkJob }> {
  return request("/api/bulk-actions", { method: "POST", body: JSON.stringify(input) });
}

export function fetchBulkJob(id: string): Promise<{ job: BulkJob }> {
  return request(`/api/bulk-actions/${id}`);
}

export function switchRole(role: "reviewer" | "viewer") {
  return request(`/api/session`, { method: "POST", body: JSON.stringify({ role }) });
}
