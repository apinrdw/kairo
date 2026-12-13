import { useState } from "react"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"

/**
 * Starts "Sign in with Google" for a Staff member whose Account uses Google.
 * Google redirects back to /sign-in?step=totp (Accounts with TOTP), to `callbackURL`
 * (no TOTP yet: the session only works to enroll it), or to `errorCallbackURL?error=…`.
 */
export function GoogleButton({
  callbackURL = "/",
  errorCallbackURL = "/sign-in",
}: {
  callbackURL?: string
  errorCallbackURL?: string
}) {
  const [pending, setPending] = useState(false)

  async function onClick() {
    setPending(true)
    const result = await adminAuthClient.signIn.social({
      provider: "google",
      callbackURL,
      errorCallbackURL,
    })
    if (result.error) setPending(false)
  }

  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={onClick}
    >
      Sign in with Google
    </Button>
  )
}

const GOOGLE_ERRORS: Record<string, string> = {
  signup_disabled:
    "No Kairo Admin Account uses that Google email. Ask an Owner for a Staff invitation.",
  account_not_linked:
    "Verify your Account's email first, then sign in with Google.",
  unable_to_link_account:
    "Google hasn't verified that account's email, so it can't be used here.",
}

/** Friendly text for the ?error= code Better Auth appends after a failed Google round trip. */
export function googleErrorMessage(code: string | undefined) {
  if (!code) return null
  return GOOGLE_ERRORS[code] ?? "Google sign-in didn't work. Please try again."
}
