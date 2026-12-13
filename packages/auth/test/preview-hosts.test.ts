import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createAdminAuth } from "../src/admin"
import { createStorefrontAuth } from "../src/storefront"
import { shopper } from "./storefront-harness"

// The allowlists apps/*/cloudflare.config.ts set for `staging`: the staging
// Worker and its `<branch>-…-staging` Previews (ADR 0005).
const staging = {
  storefront: {
    url: "https://storefront-staging.z168.workers.dev",
    hosts:
      "storefront-staging.z168.workers.dev, *-storefront-staging.z168.workers.dev",
    preview: "https://feat-auth-storefront-staging.z168.workers.dev",
  },
  admin: {
    url: "https://backend-staging.z168.workers.dev",
    hosts:
      "backend-staging.z168.workers.dev,*-backend-staging.z168.workers.dev",
    preview: "https://feat-auth-backend-staging.z168.workers.dev",
  },
}

const deps = { sendEmail: async () => {}, rateLimit: false }

function post(
  handler: (request: Request) => Promise<Response>,
  origin: string,
  path: string,
  body: unknown
) {
  return handler(
    new Request(`${origin}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(body),
    })
  )
}

describe("Storefront on staging Previews", () => {
  const { url, hosts, preview } = staging.storefront
  const auth = createStorefrontAuth(
    { ...env, BETTER_AUTH_URL: url, BETTER_AUTH_ALLOWED_HOSTS: hosts },
    deps
  )
  const signUp = (origin: string) =>
    post(auth.handler, origin, "/sign-up/email", shopper())

  it("accepts the staging Worker", async () => {
    expect((await signUp(url)).status).toBe(200)
  })

  it("accepts a branch Preview", async () => {
    expect((await signUp(preview)).status).toBe(200)
  })

  it("refuses a host outside the allowlist", async () => {
    expect(
      (await signUp("https://evil-storefront.z168.workers.dev")).status
    ).toBe(403)
  })
})

describe("Admin on staging Previews", () => {
  const { url, hosts, preview } = staging.admin
  const auth = createAdminAuth(
    {
      ...env,
      BETTER_AUTH_URL: url,
      BETTER_AUTH_ALLOWED_HOSTS: hosts,
      ADMIN_SETUP_TOKEN: "test-setup-token",
    },
    deps
  )
  // No such Account: a trusted origin gets 401, a refused one 403.
  const signIn = (origin: string) =>
    post(auth.handler, origin, "/sign-in/email", {
      email: "nobody@example.com",
      password: "not-a-real-password",
    })

  it("accepts the staging Worker", async () => {
    expect((await signIn(url)).status).toBe(401)
  })

  it("accepts a branch Preview", async () => {
    expect((await signIn(preview)).status).toBe(401)
  })

  it("refuses a host outside the allowlist", async () => {
    expect((await signIn("https://evil-backend.z168.workers.dev")).status).toBe(
      403
    )
  })

  it("sends Google back to the Preview's own host", async () => {
    // So a Preview needs its callback URL registered on the Google client
    // (docs/google-oauth.md); Google allows no wildcards.
    const response = await post(auth.handler, preview, "/sign-in/social", {
      provider: "google",
      callbackURL: "/",
    })
    const { url: googleUrl } = await response.json<{ url: string }>()
    expect(new URL(googleUrl).searchParams.get("redirect_uri")).toBe(
      `${preview}/api/auth/callback/google`
    )
  })
})
