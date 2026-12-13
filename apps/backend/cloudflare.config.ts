import { defineConfig } from "cf/config"
import { catalogBindings } from "../../packages/catalog/cloudflare-bindings.ts"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `backend` Worker, `staging` deploys `backend-staging`, and
// `development` (`vite dev`) uses the shared local D1 and R2 state.
//
// BETTER_AUTH_SECRET is a Worker secret, set outside this file. In `vite dev`
// it and BETTER_AUTH_URL fall back to local values (src/server/auth.ts).
const adminUrls: Record<string, string> = {
  production: "https://backend.z168.workers.dev",
  staging: "https://backend-staging.z168.workers.dev",
}

export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "backend-staging" : "backend",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    entrypoint: "@tanstack/react-start/server-entry",
    env: {
      ...catalogBindings(mode),
      ...(mode && adminUrls[mode] && {
        BETTER_AUTH_URL: { type: "text" as const, value: adminUrls[mode] },
      }),
    },
  },
}))
