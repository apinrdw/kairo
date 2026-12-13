import { defineConfig } from "vite"
import { cloudflare } from "@cloudflare/vite-plugin"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    cloudflare({
      viteEnvironment: { name: "ssr" },
      // Both apps share one local D1 state dir with `npm run db:migrate:local`.
      persistState: { path: "../../.wrangler/state" },
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})
