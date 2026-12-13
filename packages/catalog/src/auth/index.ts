import { betterAuth } from "better-auth"
import type { BetterAuthPlugin } from "better-auth"
import { isAPIError } from "better-auth/api"
import { admin } from "better-auth/plugins"
import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import { drizzle } from "drizzle-orm/d1"
import { createCatalog } from "../index"
import type { Catalog } from "../index"
import { fail, ok } from "../result"
import type { Result } from "../result"
import * as schema from "./schema"

export interface StaffAuthOptions {
  /** `BETTER_AUTH_SECRET`: signs session cookies. At least 32 characters. */
  secret: string
  /** The Admin's public origin, e.g. `http://localhost:3001`. */
  baseURL: string
  /** Extra Better Auth plugins, e.g. `tanstackStartCookies()` (keep it last). */
  plugins?: Array<BetterAuthPlugin>
}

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
    plugins: [admin(), ...(options.plugins ?? [])],
  })
}

/** Better Auth's default minimum, which its own password endpoints enforce. */
const MIN_PASSWORD_LENGTH = 8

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
  input: { name: string; email: string; password: string }
): Promise<Result<Staff>> {
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    return fail({
      code: "invalid-staff-password",
      message: `A Staff password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
    })
  }
  try {
    // No request headers: the admin plugin skips its permission check for
    // server-side calls, which is what a seed needs.
    const { user } = await auth.api.createUser({ body: input })
    return ok({ id: user.id, name: user.name, email: user.email })
  } catch (error) {
    if (
      isAPIError(error) &&
      error.body?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
    ) {
      return fail({
        code: "staff-email-taken",
        email: input.email,
        message: `A Staff account for ${input.email} already exists.`,
      })
    }
    throw error
  }
}

/**
 * The Admin's gate. Resolves the signed-in Staff member from the request
 * headers (the session cookie) and only then hands out the catalog commands.
 * Every Admin server function gets its catalog from here, via middleware.
 */
export async function authenticateStaff(
  auth: StaffAuth,
  d1: D1Database,
  headers: Headers
): Promise<Result<{ staff: Staff; catalog: Catalog }>> {
  const session = await auth.api.getSession({ headers })
  if (!session) {
    return fail({
      code: "unauthenticated",
      message: "Sign in as Staff to continue.",
    })
  }
  const { id, name, email } = session.user
  return ok({ staff: { id, name, email }, catalog: createCatalog(d1) })
}
