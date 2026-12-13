import { defineConfig } from "cf/config"
import { catalogBindings } from "../../packages/catalog/cloudflare-bindings.ts"
import { emailBindings } from "../../packages/email/cloudflare-bindings.ts"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `backend` Worker, `staging` deploys `backend-staging`, and
// `development` (`vite dev`) uses the shared local D1 and R2 state.
//
// BETTER_AUTH_SECRET (the same value as the Storefront's), ADMIN_SETUP_TOKEN,
// GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are Worker secrets, set outside
// this file. In `vite dev` they come from .dev.vars (see .dev.vars.example).
const adminUrls = {
  production: "https://backend.z168.workers.dev",
  staging: "https://backend-staging.z168.workers.dev",
  development: "http://localhost:3001",
}

export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "backend-staging" : "backend",
    compatibilityDate: "2026-12-08",
    // Required: Better Auth hashes passwords with node:crypto scrypt.
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    entrypoint: "@tanstack/react-start/server-entry",
    env: {
      ...catalogBindings(mode),
      ...emailBindings(mode),
      BETTER_AUTH_URL: {
        type: "text" as const,
        value:
          adminUrls[
            mode === "staging" || mode === "development" ? mode : "production"
          ],
      },
    },
  },
}))
