import { APIError } from "better-auth/api"
import type { Permission } from "./access"
import { staffVerdict } from "./staff"
import type { SignedIn, StaffCheckOptions, StaffDenial } from "./staff"

/** How each Staff denial answers from an auth endpoint. */
export const DENIALS: Record<
  StaffDenial,
  { status: "UNAUTHORIZED" | "FORBIDDEN"; message: string }
> = {
  "signed-out": { status: "UNAUTHORIZED", message: "Sign in to the Admin." },
  "second-factor-required": {
    status: "FORBIDDEN",
    message: "Verify your second factor first.",
  },
  "no-access": { status: "FORBIDDEN", message: "You have no Admin access." },
  forbidden: { status: "FORBIDDEN", message: "Your Staff role can't do this." },
  "stale-session": {
    status: "FORBIDDEN",
    message:
      "Sign in again to do this (your sign-in is older than 10 minutes).",
  },
}

/**
 * The Staff check inside an auth endpoint; throws an APIError with the denial as
 * `code`. (The Admin app's server functions use `requireStaff` middleware instead.)
 */
export function assertStaffEndpoint(
  found: SignedIn | null | undefined,
  permission: Permission,
  options?: StaffCheckOptions
) {
  const access = staffVerdict(found, permission, options)
  if (!access.ok) {
    const { status, message } = DENIALS[access.reason]
    throw new APIError(status, {
      code: access.reason.toUpperCase().replaceAll("-", "_"),
      message,
    })
  }
  return access
}
