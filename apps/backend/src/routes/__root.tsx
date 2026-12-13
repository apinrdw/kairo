import { createRootRoute, redirect } from "@tanstack/react-router"
import { rootRouteOptions } from "@workspace/ui/root-route"
import { getAdminGate } from "@/server/staff"

/** Pages a signed-out visitor may open once setup is done. */
const PUBLIC_PATHS = new Set(["/sign-in", "/no-access", "/setup"])
/** Staff invitation links (/invitations/<token>): the invitee has no Staff access yet. */
const PUBLIC_PREFIXES = ["/invitations/"]

const isPublic = (path: string) =>
  PUBLIC_PATHS.has(path) || PUBLIC_PREFIXES.some((p) => path.startsWith(p))

export const Route = createRootRoute({
  ...rootRouteOptions({ title: "Kairo Admin" }),
  // Routes every request; server functions still run the Staff check themselves.
  beforeLoad: async ({ location }) => {
    const gate = await getAdminGate()
    const path = location.pathname
    if (gate.setupOpen) {
      if (path !== "/setup") throw redirect({ to: "/setup" })
      return { gate }
    }
    if (isPublic(path)) return { gate }
    if (gate.access === "no-access") throw redirect({ to: "/no-access" })
    if (gate.access !== "ok") throw redirect({ to: "/sign-in" })
    return { gate }
  },
})
