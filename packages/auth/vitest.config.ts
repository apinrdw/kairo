import path from "node:path"
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      // The database's one migration chain lives in @workspace/catalog.
      const migrations = await readD1Migrations({
        projectPath: path.join(import.meta.dirname, "../catalog"),
        migrationsDir: "migrations",
        migrationsPattern: "migrations/*/migration.sql",
      })
      return {
        wrangler: { configPath: "./wrangler.test.jsonc" },
        remoteBindings: false,
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }
    }),
  ],
  test: { setupFiles: ["./test/apply-migrations.ts"] },
})
