import { defineConfig } from "cf/config"

// Modes map to environments (ADR 0003): `production` (default for builds)
// deploys the `backend` Worker, `staging` deploys `backend-staging`.
export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "staging" ? "backend-staging" : "backend",
    compatibilityDate: "2026-12-08",
    observability: { enabled: true },
    entrypoint: "@tanstack/react-start/server-entry",
  },
}))
