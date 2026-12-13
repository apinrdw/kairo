import { env } from "cloudflare:workers"
import type { ImageDelivery } from "@workspace/catalog/images"

/**
 * Where this Worker's pages load images from. In production: the bucket's
 * custom domain (`IMAGES_BASE_URL`) with Image Transformations. In local
 * dev: the original from local R2, through the `/images/$` route.
 */
export const imageDelivery = (): ImageDelivery =>
  import.meta.env.DEV
    ? { baseUrl: "/images", transform: false }
    : { baseUrl: env.IMAGES_BASE_URL, transform: true }
