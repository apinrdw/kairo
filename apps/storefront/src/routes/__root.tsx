import { createRootRoute } from "@tanstack/react-router"
import { rootRouteOptions } from "@workspace/ui/root-route"

export const Route = createRootRoute(
  rootRouteOptions({ title: "Kairo Storefront" })
)
