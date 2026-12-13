import { defineConfig } from "cf/config"
import { catalogBindings } from "../../packages/catalog/cloudflare-bindings.ts"
import { emailBindings } from "../../packages/email/cloudflare-bindings.ts"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `storefront` Worker, `staging` deploys `storefront-staging`, and
// `development` (`vite dev`) uses the shared local D1 and R2 state.
//
// Secrets (BETTER_AUTH_SECRET, the same value as the Admin's; GOOGLE_CLIENT_ID;
// GOOGLE_CLIENT_SECRET) are not set here. They come from Infisical: the deploy
// scripts upload them with every version (ADR 0005, secrets.env), and
// `vite dev` reads .dev.vars, which `npm run env:pull` writes. They're declared
// as `secret` bindings in `development` only: that is how `vite dev`
// (plugin v2) loads them from .dev.vars.
const storefrontUrls = {
  production: "https://storefront.z168.workers.dev",
  staging: "https://storefront-staging.z168.workers.dev",
  development: "http://localhost:3000",
}

// Staging also serves Previews from
// `<branch>-storefront-staging.z168.workers.dev`, so Better Auth takes its base
// URL from the request host when the host matches one of these
// (packages/auth). Production keeps one fixed URL.
const storefrontAllowedHosts: Record<string, string> = {
  staging:
    "storefront-staging.z168.workers.dev,*-storefront-staging.z168.workers.dev",
}

const text = (value: string) => ({ type: "text" as const, value })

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
      BETTER_AUTH_URL: text(
        storefrontUrls[
          mode === "staging" || mode === "development" ? mode : "production"
        ]
      ),
      ...(mode &&
        storefrontAllowedHosts[mode] && {
          BETTER_AUTH_ALLOWED_HOSTS: text(storefrontAllowedHosts[mode]),
        }),
    },
  },
}))
