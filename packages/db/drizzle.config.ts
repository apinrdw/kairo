import { defineConfig } from "drizzle-kit"

// drizzle-kit generates the SQL; `wrangler d1 migrations apply` applies it (see README).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: "./migrations",
})
