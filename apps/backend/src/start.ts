import { createStart } from "@tanstack/react-start"
import { staffOnly } from "./server/staff-only"

// Every Admin server function requires a signed-in Staff member.
export const startInstance = createStart(() => ({
  functionMiddleware: [staffOnly],
}))
