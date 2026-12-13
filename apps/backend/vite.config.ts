import { defineConfig } from "vite"
import { cloudflare } from "@cloudflare/vite-plugin"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    // Both apps persist local bindings to the repo root, so they share one
    // local D1. `npm run db:migrate:local` migrates the same state. Each app
    // needs its own inspector port, or the second one fails to start.
    cloudflare({
      viteEnvironment: { name: "ssr" },
      persistState: { path: "../../.wrangler/state" },
      inspectorPort: 9231,
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
