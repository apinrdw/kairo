import { defineConfig } from "cf/config"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `storefront` Worker, `staging` deploys `storefront-staging`.
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "storefront-staging" : "storefront",
    compatibilityDate: "2026-12-08",
    observability: { enabled: true },
    entrypoint: "@tanstack/react-start/server-entry",
  },
}))
