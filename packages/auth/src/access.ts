import { createAccessControl } from "better-auth/plugins/access"

/**
 * What a Staff role may do in the Admin (spec 0001, "Staff roles and permissions").
 * New resources are added here as Admin features land. Support never gets a write.
 */
const statement = {
  catalog: ["read", "write"],
  order: ["read", "write"],
  stock: ["read", "write"],
  customer: ["read"],
  staff: ["read", "invite", "change-role", "remove", "reset-factors"],
  audit: ["read"],
} as const

const ac = createAccessControl(statement)

/** Every Staff role, most powerful first. */
export const STAFF_ROLES = ["owner", "manager", "support"] as const

export type StaffRole = (typeof STAFF_ROLES)[number]

const roles: Record<StaffRole, ReturnType<typeof ac.newRole>> = {
  owner: ac.newRole({
    catalog: ["read", "write"],
    order: ["read", "write"],
    stock: ["read", "write"],
    customer: ["read"],
    staff: ["read", "invite", "change-role", "remove", "reset-factors"],
    audit: ["read"],
  }),
  manager: ac.newRole({
    catalog: ["read", "write"],
    order: ["read", "write"],
    stock: ["read", "write"],
    customer: ["read"],
  }),
  support: ac.newRole({
    catalog: ["read"],
    order: ["read"],
    customer: ["read"],
  }),
}

/** e.g. `{ staff: ["invite"] }`; every listed action must be allowed. */
export type Permission = {
  [Resource in keyof typeof statement]?: Array<
    (typeof statement)[Resource][number]
  >
}

export function isStaffRole(role: unknown): role is StaffRole {
  return (STAFF_ROLES as ReadonlyArray<unknown>).includes(role)
}

export function hasPermission(role: unknown, permission: Permission) {
  return isStaffRole(role) && roles[role].authorize(permission).success
}
