# Deploy with the `cf` CLI and Cloudflare Vite plugin v2, not the documented Wrangler recipe

Both apps deploy to Cloudflare Workers with the `cf` CLI and `@cloudflare/vite-plugin` v2. Each app has a `cloudflare.config.ts`, and Workers Builds runs `npx cf deploy` / `npx cf previews deploy`. This goes against every published TanStack Start guide (as of 2026-12), which still uses plugin v1 with `wrangler.jsonc` and `wrangler deploy`. We chose v2 + `cf` because it is where Cloudflare's tooling is going: plugin v2 no longer reads Wrangler config, and Wrangler cannot deploy v2 builds. Starting on v1 would mean a forced migration later. The cost is that no official TanStack Start recipe exists for v2 yet, so the Storefront is set up first as a spike to prove that the build and deploy work before the Admin follows.

## Considered Options

- **Plugin v1 + `wrangler.jsonc` + `wrangler deploy`**: documented and proven for TanStack Start, but on a config format and deploy path Cloudflare has already left behind.
- **GitHub Actions running `cf deploy`**: rejected in favour of Workers Builds so Cloudflare owns the build, preview URLs and PR comments without us managing an API token in GitHub.

## Consequences

- `cf` and `@cloudflare/vite-plugin` are pinned as devDependencies, so local and Workers Builds deploys use the same versions.
- Do not "fix" the setup by adding a `wrangler.jsonc`: plugin v2 throws if it finds one without a `cloudflare.config.ts`.
