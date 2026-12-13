import { createFileRoute } from "@tanstack/react-router"
import { getAuth } from "@/server/auth"

// Mounts this app's Better Auth handler at /api/auth/* (ADR 0007).
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => getAuth().handler(request),
      POST: ({ request }) => getAuth().handler(request),
    },
  },
})
