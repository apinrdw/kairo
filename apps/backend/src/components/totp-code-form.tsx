import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import { Field, FormMessage } from "@workspace/ui/components/auth-form"
import type { ReactNode } from "react"
import { useAuthAction } from "./use-auth-action"

/**
 * Asks for a code from the authenticator app and verifies it: finishes a password
 * sign-in, or confirms TOTP enrollment for the signed-in Account.
 */
export function TotpCodeForm({
  submitLabel,
  onVerified,
}: {
  submitLabel: ReactNode
  onVerified: () => Promise<void>
}) {
  const { error, pending, run } = useAuthAction()

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const result = await run(() =>
      adminAuthClient.twoFactor.verifyTotp({ code: String(form.get("code")) })
    )
    if (!result.error) await onVerified()
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <Field
        label="Code from your authenticator app"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
      />
      {error && <FormMessage>{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {submitLabel}
      </Button>
    </form>
  )
}
