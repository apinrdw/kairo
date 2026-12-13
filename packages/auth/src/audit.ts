/** A JSON value, as stored in `details`. */
export type Json =
  string | number | boolean | null | Array<Json> | { [key: string]: Json }

/** Every action the Admin records (spec 0001, "Audit log"). */
export type AuditAction =
  | "setup.completed"
  | "invitation.sent"
  | "invitation.accepted"
  | "invitation.revoked"
  | "role.changed"
  | "staff.removed"
  | "factors.reset"

export interface NewAuditEvent {
  /** Pass one when later statements must refer to the event; random otherwise. */
  id?: string
  action: AuditAction
  /** null = the setup wizard. */
  actorUserId: string | null
  subjectUserId: string | null
  /** Always filled: the only record of who was affected once the Account is gone. */
  subjectEmail: string
  details: { [key: string]: Json }
}

/**
 * The one way to write `staff_audit_event`: a statement for a D1 batch, so the
 * event commits together with the change it records.
 *
 * - `when`: SQL condition the insert runs under, e.g. `changes() = 1` (only if the
 *   statement before it changed a row). It may refer to the event's own values:
 *   ?1 id, ?2 actor, ?3 action, ?4 subject user id, ?5 subject email.
 * - `computedDetails`: details only SQL can know at batch time, as key → SQL
 *   expression; a NULL result leaves the key out.
 */
export function auditStatement(
  db: D1Database,
  event: NewAuditEvent,
  {
    when = "1",
    computedDetails = {},
  }: { when?: string; computedDetails?: Record<string, string> } = {}
) {
  const pairs = Object.entries(computedDetails).map(
    ([key, sql]) => `'${key.replaceAll("'", "''")}', (${sql})`
  )
  const details = pairs.length
    ? `json_patch(?6, json_object(${pairs.join(", ")}))`
    : "?6"
  return db
    .prepare(
      `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details)
       SELECT ?1, ?2, ?3, ?4, ?5, ${details} WHERE ${when}`
    )
    .bind(
      event.id ?? crypto.randomUUID(),
      event.actorUserId,
      event.action,
      event.subjectUserId,
      event.subjectEmail,
      JSON.stringify(event.details)
    )
}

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
