// The D1 database, R2 bucket and image origin that both apps bind, per mode.
// Each app's cloudflare.config.ts spreads these into its Worker's `env`.
//
// `development` keeps the placeholder D1 id that packages/catalog/wrangler.jsonc
// uses, so `vite dev` in both apps and `npm run db:migrate:local` share one
// local database. Deployed modes name their resources; `cf deploy` creates any
// that don't exist yet.

const resources = {
  production: {
    database: "kairo",
    bucket: "kairo-images",
    // Placeholder until the R2 custom domain exists (#32).
    imagesBaseUrl: "https://images.kairo.example",
  },
  staging: {
    database: "kairo-staging",
    bucket: "kairo-images-staging",
    imagesBaseUrl: "https://images-staging.kairo.example",
  },
}

const LOCAL_D1_ID = "00000000-0000-4000-8000-00000000d1d1"

export function catalogBindings(mode: string | undefined) {
  const deployed = mode === "staging" ? resources.staging : resources.production
  return {
    DB:
      mode === "development"
        ? { type: "d1" as const, id: LOCAL_D1_ID, name: "kairo" }
        : { type: "d1" as const, name: deployed.database },
    IMAGES_BUCKET: { type: "r2" as const, name: deployed.bucket },
    // Local dev ignores this and serves originals from /images.
    IMAGES_BASE_URL: { type: "text" as const, value: deployed.imagesBaseUrl },
  }
}
