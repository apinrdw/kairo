/** A Staff invitation that can still be accepted, for the Staff page. */
export interface PendingInvitation {
  id: string
  email: string
  role: string
  expiresAt: Date
  createdAt: Date
}

/** Pending invitations, newest first. No Staff check: callers check `staff: read`. */
export async function listPendingInvitations(
  db: D1Database
): Promise<Array<PendingInvitation>> {
  const { results } = await db
    .prepare(
      `SELECT id, email, role, expires_at, created_at FROM staff_invitation
       WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC, rowid DESC`
    )
    .bind(Date.now())
    .all<{
      id: string
      email: string
      role: string
      expires_at: number
      created_at: number
    }>()
  return results.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    expiresAt: new Date(row.expires_at),
    createdAt: new Date(row.created_at),
  }))
}
