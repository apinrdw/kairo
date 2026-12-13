import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import type { BetterAuthOptions } from "better-auth"
import { authSchema, connect } from "@workspace/catalog/auth"
import { createEmailSender } from "@workspace/email"
import type { EmailEnv, EmailSender } from "@workspace/email"
import { scopeSessionsToApp } from "./app-sessions"

/** Bindings and vars each app's Worker passes to its auth factory. */
export interface AuthEnv extends EmailEnv {
  DB: D1Database
  /** Same value in both apps: it signs both apps' cookies. */
  BETTER_AUTH_SECRET: string
  /** This app's own origin, e.g. http://localhost:3000. */
  BETTER_AUTH_URL: string
  /**
   * Comma-separated hosts this app is also served from, e.g. staging's
   * `<branch>-backend-staging.z168.workers.dev` Previews. When set, Better Auth
   * takes its base URL (and so trusted origins and OAuth callbacks) from the
   * request host if it matches, else falls back to BETTER_AUTH_URL.
   */
  BETTER_AUTH_ALLOWED_HOSTS?: string
}

/** Overrides for tests; production uses the defaults built from env. */
export interface AuthDeps {
  sendEmail?: EmailSender
  /** Tests switch rate limiting off; it is always on otherwise. */
  rateLimit?: boolean
}

export type App = "storefront" | "admin"

/**
 * Options both apps' instances share. They point at the same D1 and agree on the
 * Account schema (ADR 0007). Each factory layers its own differences on top.
 */
export function sharedOptions(env: AuthEnv, app: App, deps: AuthDeps = {}) {
  return {
    appName: "Kairo",
    baseURL: baseURL(env),
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.BETTER_AUTH_URL],
    // transaction: false (the default): D1 has no interactive transactions.
    // Each instance only sees its own app's session rows (see ./app-sessions).
    database: scopeSessionsToApp(
      drizzleAdapter(connect(env.DB), {
        provider: "sqlite",
        schema: authSchema,
      }),
      app
    ),
    user: {
      additionalFields: {
        // null = Customer only; otherwise a Staff role (owner | manager | support).
        role: { type: "string", required: false, input: false },
      },
    },
    session: {
      additionalFields: {
        // Which app created the session (ADR 0006). Set by the hook below, never by clients.
        app: { type: "string", required: false, input: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => ({ data: { ...session, app } }),
        },
      },
    },
    rateLimit: rateLimit(deps),
    advanced: {
      // Cloudflare puts the client IP here; Better Auth only reads x-forwarded-for by default.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
  } satisfies BetterAuthOptions
}

/**
 * One fixed URL, or, where Previews serve the app from other hosts (staging),
 * the request's host if it is on the allowlist (ADR 0005).
 */
function baseURL(env: AuthEnv): NonNullable<BetterAuthOptions["baseURL"]> {
  const allowedHosts = (env.BETTER_AUTH_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean)
  if (!allowedHosts.length) return env.BETTER_AUTH_URL
  return {
    allowedHosts,
    protocol: "https",
    fallback: env.BETTER_AUTH_URL,
  }
}

const MINUTE = 60
const tight = { window: MINUTE, max: 5 }

/**
 * Spec 0001, "Security notes". Better Auth only turns rate limiting on when
 * NODE_ENV is "production", which nothing sets on Workers, so it is switched on
 * here. Workers memory doesn't outlive a request, so counts live in the
 * `rate_limit` table. Keys are client IP + path; the table is shared, so both
 * apps draw on one budget per path (they guard the same Accounts).
 */
function rateLimit(deps: AuthDeps) {
  return {
    enabled: deps.rateLimit ?? true,
    storage: "database",
    // Everything else: Better Auth's defaults (100 per 10 s; tighter built-in
    // rules for sign-up and the reset/verification emails).
    customRules: {
      "/sign-in/*": tight,
      "/two-factor/*": tight,
      "/passkey/verify-authentication": tight,
      "/change-password": tight,
      "/reset-password": tight,
      "/staff/invitations/sign-up": tight,
      // The setup wizard's own rule (5 per minute) lives in its plugin.
    },
  } satisfies BetterAuthOptions["rateLimit"]
}

export function emailSender(env: AuthEnv, deps: AuthDeps) {
  return deps.sendEmail ?? createEmailSender(env)
}
