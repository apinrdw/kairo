import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"
import { getAuth } from "./auth"

/** The signed-in Customer's Storefront session, or null for a Guest. */
export const getSession = createServerFn({ method: "GET" }).handler(
  async () => {
    const result = await getAuth().api.getSession({
      headers: getRequestHeaders(),
    })
    return result
      ? { user: { name: result.user.name, email: result.user.email } }
      : null
  }
)
