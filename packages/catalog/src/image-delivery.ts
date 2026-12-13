// How Product images reach shoppers. No Drizzle import here: this module is
// safe in client components (`@workspace/catalog/image-delivery`).

/** The two sizes the Storefront asks for. */
export type ImageSize = "thumbnail" | "large"

/** Widths in CSS pixels; keep this list short, each one is billed. */
const widths: Record<ImageSize, number> = { thumbnail: 400, large: 1200 }

/**
 * Where images are served from. In production `baseUrl` is the R2 bucket's
 * custom domain and `transform` is on, so sizes come from Cloudflare Image
 * Transformations. In local dev there are no transformations: `baseUrl` is
 * an app route that streams the original from local R2 (`imageResponse`).
 */
export type ImageDelivery = { baseUrl: string; transform: boolean }

/** The Worker bindings image delivery needs (both apps have them). */
type ImageBindings = { IMAGES_BASE_URL: string; IMAGES_BUCKET: R2Bucket }

/**
 * Where a Worker's pages load images from. In production: the bucket's
 * custom domain (`IMAGES_BASE_URL`) with Image Transformations. In local
 * dev (`local`, i.e. `import.meta.env.DEV`): the original from local R2,
 * through the app's `/images/$` route (`localImageHandlers`).
 */
export function imageDelivery(
  env: Pick<ImageBindings, "IMAGES_BASE_URL">,
  { local }: { local: boolean }
): ImageDelivery {
  return local
    ? { baseUrl: "/images", transform: false }
    : { baseUrl: env.IMAGES_BASE_URL, transform: true }
}

/** The one place image URLs are built. `key` is the image's R2 object key. */
export function imageUrl(
  key: string,
  size: ImageSize,
  delivery: ImageDelivery
): string {
  const base = delivery.baseUrl.replace(/\/+$/, "")
  return delivery.transform
    ? `${base}/cdn-cgi/image/width=${widths[size]},format=auto/${key}`
    : `${base}/${key}`
}

/**
 * Local dev only: the original image straight from the R2 binding, for the
 * app route (`/images/$`) `imageUrl` points at when there are no
 * transformations. Anywhere else (`local: false`) it's a 404: production
 * images come from the bucket's custom domain, never through a Worker.
 */
export async function localImageResponse(
  bucket: R2Bucket,
  key: string | undefined,
  { local }: { local: boolean }
): Promise<Response> {
  const object = local && key ? await bucket.get(key) : null
  if (!object) return new Response("Not found", { status: 404 })
  const headers = new Headers({ etag: object.httpEtag })
  object.writeHttpMetadata(headers)
  return new Response(object.body, { headers })
}

/** The server handlers of each app's `/images/$` route. */
export function localImageHandlers(
  env: Pick<ImageBindings, "IMAGES_BUCKET">,
  { local }: { local: boolean }
) {
  return {
    GET: ({ params }: { params: { _splat?: string } }) =>
      localImageResponse(env.IMAGES_BUCKET, params._splat, { local }),
  }
}
