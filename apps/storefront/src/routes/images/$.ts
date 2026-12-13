import { createFileRoute } from "@tanstack/react-router"
import { env } from "cloudflare:workers"
import { localImageResponse } from "@workspace/catalog/images"

// Local dev only: originals from local R2 (see src/server/image-delivery.ts).
export const Route = createFileRoute("/images/$")({
  server: {
    handlers: {
      GET: ({ params }) =>
        localImageResponse(env.IMAGES_BUCKET, params._splat, {
          local: import.meta.env.DEV,
        }),
    },
  },
})
