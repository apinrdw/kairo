import { env } from "cloudflare:workers"
import { createServerFn } from "@tanstack/react-start"
import { listPendingInvitations, listStaffMembers } from "@workspace/auth/staff"
import { requireStaff } from "./staff"

/**
 * What the Staff page shows: Staff members, pending invitations, and who is looking
 * (to mark "you"). Owners only (`staff: read`). Changes go through the
 * /api/auth/staff/* endpoints, which run their own Staff check.
 */
export const getStaffPage = createServerFn({ method: "GET" })
  .middleware([requireStaff({ staff: ["read"] })])
  .handler(async ({ context }) => {
    const [members, invitations] = await Promise.all([
      listStaffMembers(env.DB),
      listPendingInvitations(env.DB),
    ])
    return { members, invitations, viewerId: context.staff.id }
  })
