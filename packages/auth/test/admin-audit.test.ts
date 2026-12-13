import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { listAuditEvents } from "../src/audit"
import { staffAccess } from "../src/staff"
import { adminApp, freshDatabase, setUpOwner } from "./admin-helpers"

beforeEach(freshDatabase)

/** Writes an audit event the way later Staff features will (#18-#20). */
async function recordEvent(event: {
  action: string
  actorUserId?: string | null
  subjectUserId?: string | null
  subjectEmail?: string | null
  details?: unknown
  at: number
}) {
  const id = crypto.randomUUID()
  await env.DB.prepare(
    `INSERT INTO staff_audit_event (id, actor_user_id, action, subject_user_id, subject_email, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      event.actorUserId ?? null,
      event.action,
      event.subjectUserId ?? null,
      event.subjectEmail ?? null,
      JSON.stringify(event.details ?? {}),
      event.at
    )
    .run()
  return id
}

const ownerId = async () =>
  (await env.DB.prepare("SELECT id FROM user WHERE role = 'owner'").first<{
    id: string
  }>())!.id

describe("The audit log", () => {
  it("shows the setup wizard making the first Owner", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)

    const { events } = await listAuditEvents(env.DB)

    expect(events).toEqual([
      expect.objectContaining({
        action: "setup.completed",
        actor: null,
        subject: { name: owner.name, email: owner.email },
        createdAt: expect.any(Date),
      }),
    ])
  })

  it("lists events newest first and pages through a long log", async () => {
    const start = Date.parse("2027-01-01T00:00:00Z")
    const written = []
    for (let i = 0; i < 5; i++) {
      written.push(
        await recordEvent({ action: "invitation.sent", at: start + i })
      )
    }
    // Two events in the same millisecond still page without gaps or repeats.
    written.push(
      await recordEvent({ action: "invitation.sent", at: start + 4 })
    )

    const seen: Array<string> = []
    let page = await listAuditEvents(env.DB, { limit: 2 })
    const sizes = [page.events.length]
    seen.push(...page.events.map((e) => e.id))
    while (page.older) {
      page = await listAuditEvents(env.DB, { limit: 2, before: page.older })
      sizes.push(page.events.length)
      seen.push(...page.events.map((e) => e.id))
    }

    expect(sizes).toEqual([2, 2, 2])
    expect(new Set(seen).size).toBe(6)
    expect(seen.slice(-4)).toEqual([
      written[3],
      written[2],
      written[1],
      written[0],
    ])
    const times = (await listAuditEvents(env.DB)).events.map((e) =>
      e.createdAt.getTime()
    )
    expect(times).toEqual([...times].sort((a, b) => b - a))
  })

  it("names who acted and who was affected, even after an Account is gone", async () => {
    const admin = adminApp()
    const { owner } = await setUpOwner(admin)
    await recordEvent({
      action: "staff.removed",
      actorUserId: await ownerId(),
      subjectUserId: "deleted-user",
      subjectEmail: "gone@example.com",
      at: Date.now() + 1000,
    })
    await recordEvent({
      action: "invitation.sent",
      actorUserId: "deleted-owner",
      subjectEmail: "new@example.com",
      details: { role: "support" },
      at: Date.now() + 2000,
    })

    const { events } = await listAuditEvents(env.DB)

    expect(events.slice(0, 2)).toMatchObject([
      {
        action: "invitation.sent",
        actor: { id: "deleted-owner", name: null, email: null },
        subject: { name: null, email: "new@example.com" },
        details: { role: "support" },
      },
      {
        action: "staff.removed",
        actor: { name: owner.name, email: owner.email },
        subject: { name: null, email: "gone@example.com" },
      },
    ])
  })

  it("is open to Owners only", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const id = await ownerId()
    const canRead = () =>
      staffAccess(admin.auth, new Headers({ cookie }), { audit: ["read"] })

    expect(await canRead()).toMatchObject({ ok: true })
    for (const role of ["manager", "support"]) {
      await env.DB.prepare("UPDATE user SET role = ? WHERE id = ?")
        .bind(role, id)
        .run()
      expect(await canRead()).toEqual({ ok: false, reason: "forbidden" })
    }
  })
})
