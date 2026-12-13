import { createFileRoute } from "@tanstack/react-router"
import { env } from "cloudflare:workers"
import { localImageHandlers } from "@workspace/catalog/image-delivery"

// Local dev only: originals from local R2 (production uses the bucket's
// custom domain, see imageDelivery in @workspace/catalog/image-delivery).
export const Route = createFileRoute("/images/$")({
  server: {
    handlers: localImageHandlers(env, { local: import.meta.env.DEV }),
  },
})
