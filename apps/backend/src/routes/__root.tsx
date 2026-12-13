import { createRootRoute, redirect } from "@tanstack/react-router"
import { rootRouteOptions } from "@workspace/ui/root-route"
import { getSignedInStaff } from "@/server/own-account"

export const Route = createRootRoute({
  ...rootRouteOptions({ title: "Kairo Admin" }),
  // Every Admin page except sign-in needs a Staff session. Without one,
  // getSignedInStaff throws a redirect to /sign-in. A Staff member who still
  // has a one-time password only reaches the change-password screen.
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/sign-in") return { staff: null }
    const staff = await getSignedInStaff()
    if (staff.mustChangePassword && location.pathname !== "/change-password") {
      throw redirect({ to: "/change-password" })
    }
    return { staff }
  },
})
