/**
 * Two fixed users. The brief explicitly rules out real login, so there is no users table,
 * no passwords and no signup — `reviewed_by` only ever needs a stable string id.
 */
export type Role = "reviewer" | "viewer";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const USERS: Record<Role, User> = {
  reviewer: {
    id: "reviewer",
    name: "Riya (Reviewer)",
    email: "reviewer@proofdesk.test",
    role: "reviewer",
  },
  viewer: {
    id: "viewer",
    name: "Vik (Viewer)",
    email: "viewer@proofdesk.test",
    role: "viewer",
  },
};

export function isRole(value: unknown): value is Role {
  return value === "reviewer" || value === "viewer";
}
