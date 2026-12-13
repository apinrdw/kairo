import { createFileRoute } from "@tanstack/react-router"
import { staffAuth } from "@/server/auth"

// Better Auth's HTTP endpoints (sign-in, sign-out, session). Sign-up is
// disabled in its config, so /api/auth/sign-up/email is refused.
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => staffAuth().handler(request),
      POST: ({ request }) => staffAuth().handler(request),
    },
  },
})
