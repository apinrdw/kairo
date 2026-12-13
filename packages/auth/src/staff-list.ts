import type { StaffRole } from "./access"

/** A Staff member as the Staff page lists them. */
export interface StaffMember {
  id: string
  name: string
  email: string
  role: StaffRole
  /** TOTP enrolled. */
  totp: boolean
  /** Admin passkeys enrolled. */
  passkeys: number
  /** Last Admin sign-in that proved a second factor; null if none yet. */
  lastSignInAt: Date | null
}

/**
 * Staff members, Owners first, then Managers, then Support, by name. No Staff check:
 * callers check `staff: read`.
 */
export async function listStaffMembers(
  db: D1Database
): Promise<Array<StaffMember>> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.two_factor_enabled, u.admin_signed_in_at,
         (SELECT count(*) FROM admin_passkey p WHERE p.user_id = u.id) AS passkeys
       FROM user u WHERE u.role IN ('owner', 'manager', 'support')
       ORDER BY CASE u.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,
         u.name COLLATE NOCASE, u.email`
    )
    .all<{
      id: string
      name: string
      email: string
      role: StaffRole
      two_factor_enabled: number | null
      admin_signed_in_at: number | null
      passkeys: number
    }>()
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    totp: row.two_factor_enabled === 1,
    passkeys: row.passkeys,
    lastSignInAt:
      row.admin_signed_in_at === null ? null : new Date(row.admin_signed_in_at),
  }))
}
