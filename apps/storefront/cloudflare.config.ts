import { defineConfig } from "cf/config"
import { catalogBindings } from "../../packages/catalog/cloudflare-bindings.ts"
import { emailBindings } from "../../packages/email/cloudflare-bindings.ts"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `storefront` Worker, `staging` deploys `storefront-staging`, and
// `development` (`vite dev`) uses the shared local D1 and R2 state.
//
// BETTER_AUTH_SECRET (the same value as the Admin's), GOOGLE_CLIENT_ID and
// GOOGLE_CLIENT_SECRET are Worker secrets, set outside this file. They're
// declared as `secret` bindings in `development` only: that is how `vite dev`
// (plugin v2) loads them from .dev.vars, and it keeps `cf deploy` from
// refusing a deploy while one is still unset.
const storefrontUrls = {
  production: "https://storefront.z168.workers.dev",
  staging: "https://storefront-staging.z168.workers.dev",
  development: "http://localhost:3000",
}

export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "storefront-staging" : "storefront",
    compatibilityDate: "2026-12-08",
    // Required: Better Auth hashes passwords with node:crypto scrypt.
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    entrypoint: "@tanstack/react-start/server-entry",
    env: {
      ...catalogBindings(mode),
      ...emailBindings(mode),
      ...(mode === "development" && {
        BETTER_AUTH_SECRET: { type: "secret" as const },
        GOOGLE_CLIENT_ID: { type: "secret" as const },
        GOOGLE_CLIENT_SECRET: { type: "secret" as const },
        EMAIL_DEV_CONSOLE: { type: "secret" as const },
      }),
      BETTER_AUTH_URL: {
        type: "text" as const,
        value:
          storefrontUrls[
            mode === "staging" || mode === "development" ? mode : "production"
          ],
      },
    },
  },
}))
