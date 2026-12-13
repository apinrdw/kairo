import { env } from "cloudflare:workers"
import { createServerFn } from "@tanstack/react-start"
import { listAuditEvents } from "@workspace/auth/staff"
import { requireStaff } from "./staff"

/** One page of the audit log, newest first. Owners only (`audit: read`). */
export const getAuditLog = createServerFn({ method: "GET" })
  .middleware([requireStaff({ audit: ["read"] })])
  .validator((input: { before?: string }) => ({
    before: typeof input.before === "string" ? input.before : undefined,
  }))
  .handler(({ data }) => listAuditEvents(env.DB, { before: data.before }))
