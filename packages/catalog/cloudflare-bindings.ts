// The D1 database, R2 bucket and image origin that both apps bind, per mode.
// Each app's cloudflare.config.ts spreads these into its Worker's `env`.
//
// `development` keeps the placeholder D1 id that packages/catalog/wrangler.jsonc
// uses, so `vite dev` in both apps and `npm run db:migrate:local` share one
// local database. Deployed modes name their resources, and `cf deploy` creates
// any that don't exist yet. Preview deploys don't resolve a D1 binding by name,
// so a mode with Previews (staging) must also pin its database id.

export const catalogResources = {
  production: {
    database: "kairo",
    // Set once the production database exists (#32).
    databaseId: undefined as string | undefined,
    bucket: "kairo-images",
    // Placeholder until the R2 custom domain exists (#32).
    imagesBaseUrl: "https://images.kairo.example",
  },
  staging: {
    database: "kairo-staging",
    databaseId: "17aa392b-7327-4362-860c-22d83f7cf682" as string | undefined,
    bucket: "kairo-images-staging",
    imagesBaseUrl: "https://images-staging.kairo.example",
  },
}

const LOCAL_D1_ID = "00000000-0000-4000-8000-00000000d1d1"

export function catalogBindings(mode: string | undefined) {
  const deployed =
    mode === "staging" ? catalogResources.staging : catalogResources.production
  return {
    DB:
      mode === "development"
        ? { type: "d1" as const, id: LOCAL_D1_ID, name: "kairo" }
        : {
            type: "d1" as const,
            name: deployed.database,
            ...(deployed.databaseId && { id: deployed.databaseId }),
          },
    IMAGES_BUCKET: { type: "r2" as const, name: deployed.bucket },
    // Local dev ignores this and serves originals from /images.
    IMAGES_BASE_URL: { type: "text" as const, value: deployed.imagesBaseUrl },
  }
}
