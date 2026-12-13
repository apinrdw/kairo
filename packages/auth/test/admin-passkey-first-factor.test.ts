import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { staffAccess } from "../src/staff"
import {
  SETUP_TOKEN,
  adminApp,
  cookieFrom,
  freshDatabase,
  linkIn,
  person,
  registerPasskey,
  setUpOwner,
  signInWithPasskey,
} from "./admin-helpers"

beforeEach(freshDatabase)

// Spec 0001: during setup and invitation acceptance, the first factor is TOTP
// "or a passkey". The person enrolls the passkey from their pending session, then
// signs in with it, which gives a session that proved a factor.

const roleOf = (email: string) =>
  env.DB.prepare("SELECT role FROM user WHERE email = ?")
    .bind(email)
    .first<string | null>("role")

describe("A passkey as the first Admin factor", () => {
  it("lets the setup wizard finish without TOTP", async () => {
    const admin = adminApp()
    const owner = person()
    await admin.post("/staff/setup/sign-up", {
      ...owner,
      setupToken: SETUP_TOKEN,
    })
    const pending = cookieFrom(await admin.get(linkIn(admin.outbox[0])))
    const { verify, credential } = await registerPasskey(admin, pending)
    expect(verify.status).toBe(200)

    // The enrolling session itself still proved nothing.
    const tooEarly = await admin.post(
      "/staff/setup/complete",
      { setupToken: SETUP_TOKEN },
      pending
    )
    expect(tooEarly.status).toBe(403)

    const signedIn = cookieFrom(await signInWithPasskey(admin, credential!))
    const complete = await admin.post(
      "/staff/setup/complete",
      { setupToken: SETUP_TOKEN },
      signedIn
    )

    expect(complete.status).toBe(200)
    expect(await roleOf(owner.email)).toBe("owner")
    expect(
      await staffAccess(admin.auth, new Headers({ cookie: signedIn }))
    ).toMatchObject({ ok: true, role: "owner" })
  })

  it("lets an invitee accept without TOTP", async () => {
    const admin = adminApp()
    const { cookie: ownerCookie } = await setUpOwner(admin)
    const invitee = person("Ivy Invitee")
    await admin.post(
      "/staff/invitations/send",
      { email: invitee.email, role: "manager" },
      ownerCookie
    )
    const token = linkIn(admin.outbox.at(-1)!).split("/invitations/")[1]
    await admin.post("/staff/invitations/sign-up", { token, ...invitee })
    const pending = cookieFrom(
      await admin.post("/sign-in/email", {
        email: invitee.email,
        password: invitee.password,
      })
    )
    const { credential } = await registerPasskey(admin, pending)
    const signedIn = cookieFrom(await signInWithPasskey(admin, credential!))

    const accept = await admin.post(
      "/staff/invitations/accept",
      { token },
      signedIn
    )

    expect(accept.status).toBe(200)
    expect(await roleOf(invitee.email)).toBe("manager")
  })
})
