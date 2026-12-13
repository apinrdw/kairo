import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Passkeys as PasskeySection } from "@workspace/ui/components/passkeys"

/** The account page's passkey section for the Customer's Storefront passkeys. */
export function Passkeys() {
  return (
    <PasskeySection
      client={storefrontAuthClient}
      description="Sign in with your fingerprint, face or screen lock instead of a password."
    />
  )
}
