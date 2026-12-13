/** A JSON value, as stored in `details`. */
export type Json =
  string | number | boolean | null | Array<Json> | { [key: string]: Json }

/** Someone named in an audit event. Name is null once the Account is gone. */
export type AuditPerson = { name: string | null; email: string | null }

/** One Staff access change from `staff_audit_event` (spec 0001, "Audit log"). */
export type AuditEvent = {
  id: string
  /** e.g. `setup.completed`, `invitation.sent`. Unknown actions are passed through. */
  action: string
  /** Who did it; null for the setup wizard. */
  actor: (AuditPerson & { id: string }) | null
  /** Whose access changed. */
  subject: AuditPerson | null
  details: { [key: string]: Json }
  createdAt: Date
}

export type AuditPage = {
  events: Array<AuditEvent>
  /** Pass as `before` to read the next (older) page; null on the last page. */
  older: string | null
}

type Row = {
  id: string
  action: string
  actor_user_id: string | null
  actor_name: string | null
  actor_email: string | null
  subject_user_id: string | null
  subject_name: string | null
  subject_email: string | null
  subject_user_email: string | null
  details: string | null
  created_at: number
}

const cursorOf = (row: Row) => `${row.created_at}_${row.id}`

function parseCursor(before: string | undefined) {
  const match = before?.match(/^(\d+)_(.+)$/)
  return match ? { createdAt: Number(match[1]), id: match[2] } : null
}

function parseDetails(details: string | null): AuditEvent["details"] {
  try {
    const value: Json = JSON.parse(details ?? "{}")
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {}
  } catch {
    return {}
  }
}

function toEvent(row: Row): AuditEvent {
  return {
    id: row.id,
    action: row.action,
    actor: row.actor_user_id
      ? { id: row.actor_user_id, name: row.actor_name, email: row.actor_email }
      : null,
    // The user row is current; subject_email keeps the address once the Account is gone.
    subject:
      row.subject_user_id || row.subject_email
        ? {
            name: row.subject_name,
            email: row.subject_user_email ?? row.subject_email,
          }
        : null,
    details: parseDetails(row.details),
    createdAt: new Date(row.created_at),
  }
}

/**
 * Audit events newest first, one page at a time. Keyset pagination on
 * (created_at, id), so events written while someone pages don't shift the pages.
 * Callers check `{ audit: ["read"] }` first; this reads without a Staff check.
 */
export async function listAuditEvents(
  db: D1Database,
  { before, limit = 50 }: { before?: string; limit?: number } = {}
): Promise<AuditPage> {
  const cursor = parseCursor(before)
  const pageSize = Math.min(Math.max(Math.trunc(limit), 1), 200)
  const { results } = await db
    .prepare(
      `SELECT e.id, e.action, e.actor_user_id, a.name AS actor_name, a.email AS actor_email,
              e.subject_user_id, s.name AS subject_name, s.email AS subject_user_email,
              e.subject_email, e.details, e.created_at
         FROM staff_audit_event e
         LEFT JOIN user a ON a.id = e.actor_user_id
         LEFT JOIN user s ON s.id = e.subject_user_id
        WHERE ?1 IS NULL OR e.created_at < ?1 OR (e.created_at = ?1 AND e.id < ?2)
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT ?3`
    )
    .bind(cursor?.createdAt ?? null, cursor?.id ?? null, pageSize + 1)
    .all<Row>()
  const page = results.slice(0, pageSize)
  return {
    events: page.map(toEvent),
    older: results.length > pageSize ? cursorOf(page[pageSize - 1]) : null,
  }
}
