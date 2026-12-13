import { env } from "cloudflare:workers"
import { createMiddleware } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { staffCatalog } from "@workspace/auth/catalog"
import type { CatalogNeed } from "@workspace/auth/catalog"
import { getAuth } from "./auth"

/**
 * The Staff check for catalog server functions. Each one names what it needs:
 * `read` (GET), `write` (any other change) or `stock` (a change that can set a
 * Variant's Stock). Without the permission the handler never runs; with it,
 * the handler gets `context.catalog` and the signed-in `context.staff`.
 */
export const catalogAccess = (need: CatalogNeed) =>
  createMiddleware({ type: "function" }).server(async ({ next }) => {
    const access = await staffCatalog(
      getAuth(),
      new Headers(getRequestHeaders()),
      need,
      env
    )
    if (!access.ok) throw new Error(`Admin access denied: ${access.reason}`)
    return next({ context: { staff: access.staff, catalog: access.catalog } })
  })
