import { useState } from "react"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"

/**
 * Starts "Sign in with Google". The same flow signs up a new Shopper, signs in
 * an existing Customer, and joins an existing Account with the same verified
 * email. Google redirects back to /account, or to /sign-in?error=… on failure.
 */
export function GoogleButton({ label }: { label: string }) {
  const [pending, setPending] = useState(false)

  async function onClick() {
    setPending(true)
    const result = await storefrontAuthClient.signIn.social({
      provider: "google",
      callbackURL: "/account",
      errorCallbackURL: "/sign-in",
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
      {label}
    </Button>
  )
}

const GOOGLE_ERRORS: Record<string, string> = {
  account_not_linked:
    "An Account with this email already exists. Verify your email from the link we sent you, then sign in with Google.",
  email_does_not_match:
    "That Google account uses a different email from this Account.",
  account_already_linked_to_different_user:
    "That Google account already belongs to another Kairo Account.",
  unable_to_link_account:
    "Google hasn't verified that account's email, so it can't be linked.",
}

/** Friendly text for the ?error= code Better Auth appends after a failed Google round trip. */
export function googleErrorMessage(code: string | undefined) {
  if (!code) return null
  return GOOGLE_ERRORS[code] ?? "Google sign-in didn't work. Please try again."
}
