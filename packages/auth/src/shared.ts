import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import type { BetterAuthOptions } from "better-auth"
import { createDb, schema } from "@workspace/db"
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
}

/** Overrides for tests; production uses the defaults built from env. */
export interface AuthDeps {
  sendEmail?: EmailSender
}

export type App = "storefront" | "admin"

/**
 * Options both apps' instances share. They point at the same D1 and agree on the
 * Account schema (ADR 0004). Each factory layers its own differences on top.
 */
export function sharedOptions(env: AuthEnv, app: App) {
  return {
    appName: "Kairo",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.BETTER_AUTH_URL],
    // transaction: false (the default): D1 has no interactive transactions.
    // Each instance only sees its own app's session rows (see ./app-sessions).
    database: scopeSessionsToApp(
      drizzleAdapter(createDb(env.DB), { provider: "sqlite", schema }),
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
        // Which app created the session (ADR 0002). Set by the hook below, never by clients.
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
    advanced: {
      // Cloudflare puts the client IP here; Better Auth only reads x-forwarded-for by default.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
  } satisfies BetterAuthOptions
}

export function emailSender(env: AuthEnv, deps: AuthDeps) {
  return deps.sendEmail ?? createEmailSender(env)
}
