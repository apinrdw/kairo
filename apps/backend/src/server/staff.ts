import { createServerFn } from "@tanstack/react-start"

/**
 * The signed-in Staff member. Like every server function it goes through the
 * staffOnly middleware, so calling it without a session redirects to sign-in;
 * the root route's beforeLoad uses that to guard every Admin page.
 */
export const getSignedInStaff = createServerFn({ method: "GET" }).handler(
  ({ context }) => context.staff
)
