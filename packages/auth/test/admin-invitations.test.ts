import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { listPendingInvitations, staffAccess } from "../src/staff"
import {
  adminApp,
  cookieFrom,
  freshDatabase,
  linkIn,
  person,
  setUpOwner,
  shopApp,
  totpCode,
} from "./admin-helpers"

type Admin = ReturnType<typeof adminApp>

beforeEach(freshDatabase)

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

const auditEvents = () =>
  env.DB.prepare(
    "SELECT action, actor_user_id, subject_email FROM staff_audit_event WHERE action LIKE 'invitation.%' ORDER BY created_at"
  )
    .all()
    .then((r) => r.results)

/** The Owner invites `email`; returns the token from the emailed link. */
async function invite(
  admin: Admin,
  ownerCookie: string,
  email: string,
  role = "manager"
) {
  const send = await admin.post(
    "/staff/invitations/send",
    { email, role },
    ownerCookie
  )
  if (send.status !== 200) throw new Error(`invite failed: ${send.status}`)
  return linkIn(admin.outbox.at(-1)!).split("/invitations/")[1]
}

/** Enrolls TOTP from a pending session; returns the cookie of the verified session. */
async function enrollTotp(admin: Admin, pending: string, password: string) {
  const enable = await admin.post("/two-factor/enable", { password }, pending)
  const { totpURI } = await enable.json<{ totpURI: string }>()
  const confirm = await admin.post(
    "/two-factor/verify-totp",
    { code: await totpCode(totpURI) },
    pending
  )
  return cookieFrom(confirm)
}

const access = (admin: Admin, cookie: string) =>
  staffAccess(admin.auth, new Headers({ cookie }))

describe("Sending a Staff invitation", () => {
  it("emails the invitee a link and records invitation.sent", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const invitee = person("Mia Manager")

    const send = await admin.post(
      "/staff/invitations/send",
      { email: invitee.email, role: "manager" },
      cookie
    )

    expect(send.status).toBe(200)
    const mail = admin.outbox.at(-1)!
    expect(mail.to).toBe(invitee.email)
    expect(mail.text).toMatch(
      /http:\/\/localhost:3001\/invitations\/[\w-]{20,}/
    )
    expect(await auditEvents()).toEqual([
      expect.objectContaining({
        action: "invitation.sent",
        subject_email: invitee.email,
      }),
    ])
  })
})

describe("Who may invite", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(["manager", "support"])(
    "refuses a %s with an authorization error",
    async (role) => {
      const admin = adminApp()
      const { cookie } = await setUpOwner(admin)
      await env.DB.prepare("UPDATE user SET role = ?").bind(role).run()
      const sent = admin.outbox.length

      const send = await admin.post(
        "/staff/invitations/send",
        { email: person().email, role: "support" },
        cookie
      )

      expect(send.status).toBe(403)
      expect(await send.json()).toMatchObject({ code: "FORBIDDEN" })
      expect(admin.outbox).toHaveLength(sent)
      expect(await auditEvents()).toEqual([])
    }
  )

  it("asks an Owner who signed in more than 10 minutes ago to sign in again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z").getTime()
    vi.setSystemTime(start)
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const send = () =>
      admin.post(
        "/staff/invitations/send",
        { email: person().email, role: "support" },
        cookie
      )

    vi.setSystemTime(start + 9 * MINUTE)
    expect((await send()).status).toBe(200)

    vi.setSystemTime(start + 10 * MINUTE + 1000)
    const stale = await send()
    expect(stale.status).toBe(403)
    expect(await stale.json()).toMatchObject({ code: "STALE_SESSION" })
  })
})

describe("Accepting a Staff invitation", () => {
  it("lets a new person sign up, enroll TOTP and become Staff", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const invitee = person("Mia Manager")
    const token = await invite(admin, ownerCookie, invitee.email)

    const signUp = await admin.post("/staff/invitations/sign-up", {
      token,
      name: invitee.name,
      password: invitee.password,
    })
    expect(signUp.status).toBe(200)
    const pending = cookieFrom(
      await admin.post("/sign-in/email", {
        email: invitee.email,
        password: invitee.password,
      })
    )
    const early = await admin.post(
      "/staff/invitations/accept",
      { token },
      pending
    )
    expect(early.status).toBe(403)
    expect(await early.json()).toMatchObject({ code: "SECOND_FACTOR_REQUIRED" })

    const cookie = await enrollTotp(admin, pending, invitee.password)
    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      cookie
    )

    expect(accept.status).toBe(200)
    expect(await access(admin, cookie)).toMatchObject({
      ok: true,
      role: "manager",
    })
    expect(await auditEvents()).toEqual([
      expect.objectContaining({ action: "invitation.sent" }),
      expect.objectContaining({
        action: "invitation.accepted",
        subject_email: invitee.email,
      }),
    ])
  })
})

/** Signs up through the invitation and enrolls TOTP; returns the verified session cookie. */
async function newStaffSession(
  admin: Admin,
  token: string,
  invitee = person()
) {
  await admin.post("/staff/invitations/sign-up", { token, ...invitee })
  const lookup = await admin.get(`/staff/invitations/lookup?token=${token}`)
  const { email } = await lookup.json<{ email: string }>()
  const pending = cookieFrom(
    await admin.post("/sign-in/email", { email, password: invitee.password })
  )
  return enrollTotp(admin, pending, invitee.password)
}

const roleOf = (email: string) =>
  env.DB.prepare("SELECT role FROM user WHERE email = ?")
    .bind(email)
    .first("role")

describe("Accepting with an existing Customer Account", () => {
  it("has the Customer sign in, enroll TOTP and become Staff", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const shop = shopApp()
    const customer = person("Cass Customer")
    await shop.post("/sign-up/email", customer)
    await shop.get(linkIn(shop.outbox[0]))
    const token = await invite(admin, ownerCookie, customer.email, "support")

    const signUp = await admin.post("/staff/invitations/sign-up", {
      token,
      ...customer,
    })
    expect(signUp.status).toBe(409)
    expect(await signUp.json()).toMatchObject({ code: "ACCOUNT_EXISTS" })
    const pending = cookieFrom(await admin.post("/sign-in/email", customer))
    const cookie = await enrollTotp(admin, pending, customer.password)
    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      cookie
    )

    expect(accept.status).toBe(200)
    expect(await access(admin, cookie)).toMatchObject({
      ok: true,
      role: "support",
    })
  })
})

describe("Refusing an invitation", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("refuses an Account with a different email", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const invited = person()
    const token = await invite(admin, ownerCookie, invited.email)
    const otherToken = await invite(admin, ownerCookie, person().email)
    const other = await newStaffSession(admin, otherToken)

    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      other
    )

    expect(accept.status).toBe(403)
    expect(await accept.json()).toMatchObject({ code: "EMAIL_MISMATCH" })
    expect(await access(admin, other)).toEqual({
      ok: false,
      reason: "no-access",
    })
  })

  it("refuses an invitation older than 7 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z").getTime()
    vi.setSystemTime(start)
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const token = await invite(admin, ownerCookie, person().email)

    vi.setSystemTime(start + 7 * DAY - MINUTE)
    const cookie = await newStaffSession(admin, token)

    vi.setSystemTime(start + 7 * DAY + 1000)
    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      cookie
    )
    const signUp = await admin.post("/staff/invitations/sign-up", {
      token,
      ...person(),
    })

    expect(accept.status).toBe(410)
    expect(await accept.json()).toMatchObject({ code: "INVITATION_EXPIRED" })
    expect(signUp.status).toBe(410)
  })

  it("works only once", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const invitee = person()
    const token = await invite(admin, ownerCookie, invitee.email)
    const cookie = await newStaffSession(admin, token, invitee)
    await admin.post("/staff/invitations/accept", { token }, cookie)

    const again = await admin.post(
      "/staff/invitations/accept",
      { token },
      cookie
    )

    expect(again.status).toBe(410)
    expect(await again.json()).toMatchObject({ code: "INVITATION_USED" })
    expect(
      (await auditEvents()).filter((e) => e.action === "invitation.accepted")
    ).toHaveLength(1)
  })

  it("lets only one of two simultaneous accepts through", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const invitee = person()
    const token = await invite(admin, ownerCookie, invitee.email)
    const cookie = await newStaffSession(admin, token, invitee)

    const results = await Promise.all(
      [1, 2].map(() =>
        admin.post("/staff/invitations/accept", { token }, cookie)
      )
    )

    expect(results.map((r) => r.status).sort()).toEqual([200, 410])
    expect(
      (await auditEvents()).filter((e) => e.action === "invitation.accepted")
    ).toHaveLength(1)
  })
})

describe("Revoking an invitation", () => {
  async function pendingInvitation() {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const invitee = person()
    const send = await admin.post(
      "/staff/invitations/send",
      { email: invitee.email, role: "manager" },
      ownerCookie
    )
    const { id } = await send.json<{ id: string }>()
    const token = linkIn(admin.outbox.at(-1)!).split("/invitations/")[1]
    return { admin, ownerCookie, invitee, id, token }
  }

  it("lets an Owner revoke a pending invitation, once, with one audit event", async () => {
    const { admin, ownerCookie, invitee, id, token } = await pendingInvitation()
    const cookie = await newStaffSession(admin, token, invitee)

    const revoke = await admin.post(
      "/staff/invitations/revoke",
      { id },
      ownerCookie
    )
    const again = await admin.post(
      "/staff/invitations/revoke",
      { id },
      ownerCookie
    )

    expect(revoke.status).toBe(200)
    expect(again.status).toBe(410)
    expect(await auditEvents()).toEqual([
      expect.objectContaining({ action: "invitation.sent" }),
      expect.objectContaining({
        action: "invitation.revoked",
        subject_email: invitee.email,
      }),
    ])
    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      cookie
    )
    expect(accept.status).toBe(410)
    expect(await accept.json()).toMatchObject({ code: "INVITATION_REVOKED" })
    expect(await roleOf(invitee.email)).toBeNull()
  })

  it("refuses a Manager", async () => {
    const { admin, ownerCookie, id } = await pendingInvitation()
    await env.DB.prepare(
      "UPDATE user SET role = 'manager' WHERE role = 'owner'"
    ).run()

    const revoke = await admin.post(
      "/staff/invitations/revoke",
      { id },
      ownerCookie
    )

    expect(revoke.status).toBe(403)
  })

  it("happens when the same email is invited again", async () => {
    const { admin, ownerCookie, invitee, token, id } = await pendingInvitation()

    const second = await invite(admin, ownerCookie, invitee.email, "support")

    const first = await admin.get(`/staff/invitations/lookup?token=${token}`)
    expect(await first.json()).toMatchObject({ status: "revoked" })
    // Still one event per send; the second names the invitation it replaced.
    const sent = await env.DB.prepare(
      "SELECT details FROM staff_audit_event WHERE action = 'invitation.sent' ORDER BY created_at"
    ).all<{ details: string }>()
    const details = sent.results.map((r) => JSON.parse(r.details))
    expect(details).toHaveLength(2)
    expect(details[0]).not.toHaveProperty("supersededInvitationId")
    expect(details[1]).toMatchObject({
      role: "support",
      supersededInvitationId: id,
    })
    expect(
      (await auditEvents()).filter((e) => e.action === "invitation.revoked")
    ).toEqual([])
    const cookie = await newStaffSession(admin, second, invitee)
    await admin.post("/staff/invitations/accept", { token: second }, cookie)
    expect(await roleOf(invitee.email)).toBe("support")
  })
})

describe("Inviting someone who is already Staff", () => {
  it("is refused", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)

    const send = await admin.post(
      "/staff/invitations/send",
      { email: owner.email, role: "support" },
      cookie
    )

    expect(send.status).toBe(409)
    expect(await send.json()).toMatchObject({ code: "ALREADY_STAFF" })
  })
})

describe("Listing pending invitations", () => {
  it("shows only invitations that can still be accepted, newest first", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const accepted = person()
    const token = await invite(admin, ownerCookie, accepted.email)
    await admin.post(
      "/staff/invitations/accept",
      { token },
      await newStaffSession(admin, token, accepted)
    )
    const replaced = person()
    await invite(admin, ownerCookie, replaced.email, "support")
    await invite(admin, ownerCookie, replaced.email, "manager")
    const other = person()
    await invite(admin, ownerCookie, other.email, "owner")

    const pending = await listPendingInvitations(env.DB)

    expect(pending).toMatchObject([
      { email: other.email, role: "owner" },
      { email: replaced.email, role: "manager" },
    ])
    expect(pending[0].expiresAt).toBeInstanceOf(Date)
  })
})
