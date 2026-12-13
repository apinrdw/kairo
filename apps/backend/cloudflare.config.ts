import { defineConfig } from "cf/config"
import { catalogBindings } from "../../packages/catalog/cloudflare-bindings.ts"
import { emailBindings } from "../../packages/email/cloudflare-bindings.ts"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `backend` Worker, `staging` deploys `backend-staging`, and
// `development` (`vite dev`) uses the shared local D1 and R2 state.
//
// Secrets (BETTER_AUTH_SECRET, the same value as the Storefront's;
// ADMIN_SETUP_TOKEN; GOOGLE_CLIENT_ID; GOOGLE_CLIENT_SECRET) are not set here.
// They come from Infisical: the deploy scripts upload them with every version
// (ADR 0005, secrets.env), and `vite dev` reads .dev.vars, which
// `npm run env:pull` writes. They're declared as `secret` bindings in
// `development` only: that is how `vite dev` (plugin v2) loads them from
// .dev.vars.
const adminUrls = {
  production: "https://backend.z168.workers.dev",
  staging: "https://backend-staging.z168.workers.dev",
  development: "http://localhost:3001",
}

// Staging also serves Previews from `<branch>-backend-staging.z168.workers.dev`,
// so Better Auth takes its base URL from the request host when the host
// matches one of these (packages/auth). Production keeps one fixed URL.
const adminAllowedHosts: Record<string, string> = {
  staging:
    "backend-staging.z168.workers.dev,*-backend-staging.z168.workers.dev",
}

const text = (value: string) => ({ type: "text" as const, value })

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
      ...(mode === "development" && {
        BETTER_AUTH_SECRET: { type: "secret" as const },
        ADMIN_SETUP_TOKEN: { type: "secret" as const },
        GOOGLE_CLIENT_ID: { type: "secret" as const },
        GOOGLE_CLIENT_SECRET: { type: "secret" as const },
        EMAIL_DEV_CONSOLE: { type: "secret" as const },
      }),
      BETTER_AUTH_URL: text(
        adminUrls[
          mode === "staging" || mode === "development" ? mode : "production"
        ]
      ),
      ...(mode &&
        adminAllowedHosts[mode] && {
          BETTER_AUTH_ALLOWED_HOSTS: text(adminAllowedHosts[mode]),
        }),
    },
  },
}))
