import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { listStaffMembers, staffAccess } from "../src/staff"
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

/** Invites a new person with `role` and walks them through acceptance. */
async function addStaff(admin: Admin, ownerCookie: string, role: string) {
  const who = person(`${role} person`)
  await admin.post(
    "/staff/invitations/send",
    { email: who.email, role },
    ownerCookie
  )
  const token = linkIn(admin.outbox.at(-1)!).split("/invitations/")[1]
  await admin.post("/staff/invitations/sign-up", { token, ...who })
  const pending = cookieFrom(
    await admin.post("/sign-in/email", {
      email: who.email,
      password: who.password,
    })
  )
  const enable = await admin.post(
    "/two-factor/enable",
    { password: who.password },
    pending
  )
  const { totpURI } = await enable.json<{ totpURI: string }>()
  const cookie = cookieFrom(
    await admin.post(
      "/two-factor/verify-totp",
      { code: await totpCode(totpURI) },
      pending
    )
  )
  const accept = await admin.post(
    "/staff/invitations/accept",
    { token },
    cookie
  )
  if (accept.status !== 200)
    throw new Error(`accept failed: ${accept.status} ${await accept.text()}`)
  return { ...who, cookie, id: await userId(who.email) }
}

const userId = async (email: string) =>
  String(
    await env.DB.prepare("SELECT id FROM user WHERE email = ?")
      .bind(email)
      .first("id")
  )

const roleOf = (id: string) =>
  env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(id).first("role")

const auditEvents = () =>
  env.DB.prepare(
    `SELECT action, actor_user_id, subject_user_id, subject_email, details
     FROM staff_audit_event WHERE action IN ('role.changed', 'staff.removed')
     ORDER BY created_at`
  )
    .all()
    .then((r) => r.results)

const access = (admin: Admin, cookie: string) =>
  staffAccess(admin.auth, new Headers({ cookie }))

describe("The Staff list", () => {
  it("lists Staff members with their role, factors and last sign-in", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const manager = await addStaff(admin, cookie, "manager")
    const shop = shopApp()
    await shop.post("/sign-up/email", person("Cass Customer"))

    const members = await listStaffMembers(env.DB)

    expect(members).toEqual([
      expect.objectContaining({
        email: owner.email,
        role: "owner",
        totp: true,
        passkeys: 0,
        lastSignInAt: expect.any(Date),
      }),
      expect.objectContaining({
        id: manager.id,
        email: manager.email,
        name: manager.name,
        role: "manager",
        totp: true,
        passkeys: 0,
        lastSignInAt: expect.any(Date),
      }),
    ])
  })

  it("shows no last sign-in until a second factor was verified", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const invitee = person()
    await admin.post(
      "/staff/invitations/send",
      { email: invitee.email, role: "support" },
      cookie
    )
    const token = linkIn(admin.outbox.at(-1)!).split("/invitations/")[1]
    await admin.post("/staff/invitations/sign-up", { token, ...invitee })
    await admin.post("/sign-in/email", invitee)
    await env.DB.prepare("UPDATE user SET role = 'support' WHERE email = ?")
      .bind(invitee.email)
      .run()

    const members = await listStaffMembers(env.DB)

    expect(members.find((m) => m.email === invitee.email)).toMatchObject({
      totp: false,
      lastSignInAt: null,
    })
  })
})

describe("Changing a Staff role", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("changes the role and records role.changed once", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const manager = await addStaff(admin, cookie, "manager")

    const change = await admin.post(
      "/staff/members/change-role",
      { userId: manager.id, role: "support" },
      cookie
    )

    expect(change.status).toBe(200)
    expect(await access(admin, manager.cookie)).toMatchObject({
      ok: true,
      role: "support",
    })
    const ownerId = await userId(owner.email)
    expect(await auditEvents()).toEqual([
      {
        action: "role.changed",
        actor_user_id: ownerId,
        subject_user_id: manager.id,
        subject_email: manager.email,
        details: JSON.stringify({ from: "manager", to: "support" }),
      },
    ])
  })

  it.each(["manager", "support"])(
    "refuses a %s with an authorization error",
    async (role) => {
      const admin = adminApp()
      const { cookie } = await setUpOwner(admin)
      const other = await addStaff(admin, cookie, "support")
      const actor = await addStaff(admin, cookie, role)

      const change = await admin.post(
        "/staff/members/change-role",
        { userId: other.id, role: "owner" },
        actor.cookie
      )

      expect(change.status).toBe(403)
      expect(await change.json()).toMatchObject({ code: "FORBIDDEN" })
      expect(await roleOf(other.id)).toBe("support")
      expect(await auditEvents()).toEqual([])
    }
  )

  it("asks an Owner who signed in more than 10 minutes ago to sign in again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z").getTime()
    vi.setSystemTime(start)
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const manager = await addStaff(admin, cookie, "manager")

    vi.setSystemTime(start + 10 * MINUTE + 1000)
    const change = await admin.post(
      "/staff/members/change-role",
      { userId: manager.id, role: "support" },
      cookie
    )

    expect(change.status).toBe(403)
    expect(await change.json()).toMatchObject({ code: "STALE_SESSION" })
    expect(await roleOf(manager.id)).toBe("manager")
  })

  it("refuses to demote the last Owner", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const ownerId = await userId(owner.email)

    const change = await admin.post(
      "/staff/members/change-role",
      { userId: ownerId, role: "manager" },
      cookie
    )

    expect(change.status).toBe(409)
    expect(await change.json()).toMatchObject({ code: "LAST_OWNER" })
    expect(await roleOf(ownerId)).toBe("owner")
    expect(await auditEvents()).toEqual([])
  })

  it("lets an Owner demote another Owner, but never both at once", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const second = await addStaff(admin, cookie, "owner")
    const firstId = await userId(owner.email)

    const [a, b] = await Promise.all([
      admin.post(
        "/staff/members/change-role",
        { userId: second.id, role: "manager" },
        cookie
      ),
      admin.post(
        "/staff/members/change-role",
        { userId: firstId, role: "manager" },
        second.cookie
      ),
    ])

    expect([a.status, b.status].sort()).toEqual([200, 409])
    const owners = await env.DB.prepare(
      "SELECT count(*) AS n FROM user WHERE role = 'owner'"
    ).first("n")
    expect(owners).toBe(1)
    expect(await auditEvents()).toHaveLength(1)
  })

  it("refuses an Account that isn't Staff", async () => {
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const shop = shopApp()
    const customer = person("Cass Customer")
    await shop.post("/sign-up/email", customer)

    const change = await admin.post(
      "/staff/members/change-role",
      { userId: await userId(customer.email), role: "owner" },
      cookie
    )

    expect(change.status).toBe(404)
    expect(await change.json()).toMatchObject({ code: "NOT_STAFF" })
    expect(await roleOf(await userId(customer.email))).toBeNull()
  })
})

describe("Removing a Staff member", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("ends their Admin sessions, keeps them a Customer, and records staff.removed once", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const manager = await addStaff(admin, cookie, "manager")
    const shop = shopApp()
    const shopSignIn = await shop.post("/sign-in/email", {
      email: manager.email,
      password: manager.password,
    })
    const shopCookie = shopSignIn.headers.get("set-cookie")!.split(";")[0]

    const remove = await admin.post(
      "/staff/members/remove",
      { userId: manager.id },
      cookie
    )

    expect(remove.status).toBe(200)
    expect(await roleOf(manager.id)).toBeNull()
    // Checked through the handler: auth.api.getSession on a revoked session clears
    // the cookie, which needs TanStack Start.
    const adminSession = await admin.get("/get-session", manager.cookie)
    expect(await adminSession.json()).toBeNull()
    // Still a Customer: the Storefront session lives on, and they can sign in again.
    const stillIn = await shop.get(`${shop.origin}/api/auth/get-session`, {
      cookie: shopCookie,
    })
    expect(await stillIn.json()).toMatchObject({
      user: { email: manager.email },
    })
    const again = await shop.post("/sign-in/email", {
      email: manager.email,
      password: manager.password,
    })
    expect(again.status).toBe(200)
    expect(await listStaffMembers(env.DB)).toHaveLength(1)
    expect(await auditEvents()).toEqual([
      {
        action: "staff.removed",
        actor_user_id: await userId(owner.email),
        subject_user_id: manager.id,
        subject_email: manager.email,
        details: JSON.stringify({ role: "manager" }),
      },
    ])
  })

  it.each(["manager", "support"])(
    "refuses a %s with an authorization error",
    async (role) => {
      const admin = adminApp()
      const { cookie } = await setUpOwner(admin)
      const other = await addStaff(admin, cookie, "support")
      const actor = await addStaff(admin, cookie, role)

      const remove = await admin.post(
        "/staff/members/remove",
        { userId: other.id },
        actor.cookie
      )

      expect(remove.status).toBe(403)
      expect(await remove.json()).toMatchObject({ code: "FORBIDDEN" })
      expect(await roleOf(other.id)).toBe("support")
      expect(await access(admin, other.cookie)).toMatchObject({ ok: true })
      expect(await auditEvents()).toEqual([])
    }
  )

  it("asks an Owner who signed in more than 10 minutes ago to sign in again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const start = new Date("2027-01-01T00:00:00Z").getTime()
    vi.setSystemTime(start)
    const admin = adminApp()
    const { cookie } = await setUpOwner(admin)
    const manager = await addStaff(admin, cookie, "manager")

    vi.setSystemTime(start + 10 * MINUTE + 1000)
    const remove = await admin.post(
      "/staff/members/remove",
      { userId: manager.id },
      cookie
    )

    expect(remove.status).toBe(403)
    expect(await remove.json()).toMatchObject({ code: "STALE_SESSION" })
    expect(await roleOf(manager.id)).toBe("manager")
  })

  it("refuses to remove the last Owner", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const ownerId = await userId(owner.email)

    const remove = await admin.post(
      "/staff/members/remove",
      { userId: ownerId },
      cookie
    )

    expect(remove.status).toBe(409)
    expect(await remove.json()).toMatchObject({ code: "LAST_OWNER" })
    expect(await access(admin, cookie)).toMatchObject({ ok: true })
    expect(await auditEvents()).toEqual([])
  })

  it("never lets two Owners remove each other at once", async () => {
    const admin = adminApp()
    const { owner, cookie } = await setUpOwner(admin)
    const second = await addStaff(admin, cookie, "owner")
    const firstId = await userId(owner.email)

    const [a, b] = await Promise.all([
      admin.post("/staff/members/remove", { userId: second.id }, cookie),
      admin.post("/staff/members/remove", { userId: firstId }, second.cookie),
    ])

    expect([a.status, b.status].sort()).toEqual([200, 409])
    expect(await listStaffMembers(env.DB)).toHaveLength(1)
    expect(await auditEvents()).toHaveLength(1)
  })
})

describe("Reading the Staff list", () => {
  it.each(["manager", "support"])(
    "is Owner-only: a %s is forbidden",
    async (role) => {
      const admin = adminApp()
      const { cookie } = await setUpOwner(admin)
      const actor = await addStaff(admin, cookie, role)

      expect(
        await staffAccess(admin.auth, new Headers({ cookie: actor.cookie }), {
          staff: ["read"],
        })
      ).toEqual({ ok: false, reason: "forbidden" })
    }
  )
})
