import { createRootRoute } from "@tanstack/react-router"
import { rootRouteOptions } from "@workspace/ui/root-route"
import { getSignedInStaff } from "@/server/staff"

export const Route = createRootRoute({
  ...rootRouteOptions({ title: "Kairo Admin" }),
  // Every Admin page except sign-in needs a Staff session. Without one,
  // getSignedInStaff throws a redirect to /sign-in.
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/sign-in") return { staff: null }
    return { staff: await getSignedInStaff() }
  },
})
