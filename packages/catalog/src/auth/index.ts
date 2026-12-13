import { betterAuth } from "better-auth"
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { admin } from "better-auth/plugins"
import { adminAc } from "better-auth/plugins/admin/access"
import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import { drizzle } from "drizzle-orm/d1"
import { createCatalog } from "../index"
import type { Catalog } from "../index"
import { fail, ok } from "../result"
import type { Result } from "../result"
import * as schema from "./schema"
import { createStaffAccount, staffAccounts } from "./staff-accounts"
import type { NewStaff, StaffAccounts } from "./staff-accounts"

export type { NewStaff, StaffAccount, StaffAccounts } from "./staff-accounts"

export interface StaffAuthOptions {
  /** `BETTER_AUTH_SECRET`: signs session cookies. At least 32 characters. */
  secret: string
  /**
   * The Admin's public origin, e.g. `http://localhost:3001`, or an allowlist
   * of hosts to take it from the request (staging Previews).
   */
  baseURL: NonNullable<BetterAuthOptions["baseURL"]>
  /** Extra Better Auth plugins, e.g. `tanstackStartCookies()` (keep it last). */
  plugins?: Array<BetterAuthPlugin>
}

/**
 * The admin plugin's endpoints (/admin/*) are only for the server: the
 * Admin manages Staff through its own server functions (`staffAccounts`,
 * which calls `auth.api` with no request). Over HTTP they would bypass the
 * Admin's middleware and offer far more than it does (impersonation, bans,
 * roles, other people's passwords), so every HTTP call to them is refused.
 */
const refuseAdminEndpointsOverHttp = createAuthMiddleware((ctx) => {
  if (ctx.path.startsWith("/admin/") && ctx.request) {
    throw new APIError("FORBIDDEN", {
      code: "ADMIN_ENDPOINT_NOT_AVAILABLE",
      message: "Manage Staff from the Admin.",
    })
  }
  return Promise.resolve()
})

/**
 * Better Auth for the Admin: Staff sign in with email and password, data in
 * D1 through the Drizzle adapter, public sign-up turned off. Staff are only
 * ever added from the server (seed command, admin plugin's createUser).
 */
export function createStaffAuth(d1: D1Database, options: StaffAuthOptions) {
  return betterAuth({
    secret: options.secret,
    baseURL: options.baseURL,
    database: drizzleAdapter(drizzle(d1), {
      provider: "sqlite",
      schema,
    }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    user: {
      additionalFields: {
        // Never accepted from a request body; only staffAccounts sets it.
        mustChangePassword: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    hooks: { before: refuseAdminEndpointsOverHttp },
    plugins: [
      // One role: every Staff member may manage every other Staff member.
      admin({
        roles: { staff: adminAc },
        defaultRole: "staff",
        adminRoles: ["staff"],
      }),
      ...(options.plugins ?? []),
    ],
  })
}

export type StaffAuth = ReturnType<typeof createStaffAuth>

export interface Staff {
  id: string
  name: string
  email: string
}

/**
 * Creates a Staff account directly on the server. Used by the seed command
 * for the first Staff member; sign-up through HTTP stays refused.
 */
export async function seedStaff(
  auth: StaffAuth,
  input: NewStaff
): Promise<Result<Staff>> {
  // No request headers: the admin plugin skips its permission check for
  // server-side calls, which is what a seed needs.
  const created = await createStaffAccount(auth, input, {
    mustChangePassword: false,
  })
  if (!created.ok) return created
  const { id, name, email } = created.value
  return ok({ id, name, email })
}

export interface StaffAccess {
  staff: Staff & { mustChangePassword: boolean }
  catalog: Catalog
  staffAccounts: StaffAccounts
}

/**
 * The Admin's gate. Resolves the signed-in Staff member from the request
 * headers (the session cookie) and only then hands out the catalog commands.
 * Every Admin server function gets its catalog from here, via middleware.
 *
 * A Staff member who still has a one-time password is refused with
 * `password-change-required`, except for calls made `forPasswordChange`
 * (the change-password screen and what it needs).
 * Pass `images` (the R2 bucket) so the catalog can change Product images.
 */
export async function authenticateStaff(
  auth: StaffAuth,
  d1: D1Database,
  headers: Headers,
  options: { forPasswordChange?: boolean; images?: R2Bucket } = {}
): Promise<Result<StaffAccess>> {
  const session = await auth.api.getSession({ headers })
  if (!session) {
    return fail({
      code: "unauthenticated",
      message: "Sign in as Staff to continue.",
    })
  }
  const { id, name, email, mustChangePassword } = session.user
  if (mustChangePassword && !options.forPasswordChange) {
    return fail({
      code: "password-change-required",
      message: "Change your one-time password to continue.",
    })
  }
  return ok({
    staff: { id, name, email, mustChangePassword: Boolean(mustChangePassword) },
    catalog: createCatalog(d1, options.images),
    staffAccounts: staffAccounts(auth, headers),
  })
}
