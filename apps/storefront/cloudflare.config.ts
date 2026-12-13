import { defineConfig } from "cf/config"
import { catalogBindings } from "../../packages/catalog/cloudflare-bindings.ts"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `storefront` Worker, `staging` deploys `storefront-staging`, and
// `development` (`vite dev`) uses the shared local D1 and R2 state.
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "storefront-staging" : "storefront",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    entrypoint: "@tanstack/react-start/server-entry",
    env: catalogBindings(mode),
  },
}))
