import { useState } from "react"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import { Field, FormMessage } from "@workspace/ui/components/auth-form"
import type { ReactNode } from "react"
import { useAuthAction } from "./use-auth-action"

/**
 * Asks for a code from the authenticator app and verifies it: finishes a password
 * sign-in, or confirms TOTP enrollment for the signed-in Account. With
 * `allowBackupCode` (sign-in only), the person can switch to one of their backup codes.
 */
export function TotpCodeForm({
  submitLabel,
  onVerified,
  allowBackupCode = false,
}: {
  submitLabel: ReactNode
  onVerified: () => Promise<void>
  allowBackupCode?: boolean
}) {
  const { error, pending, run } = useAuthAction()
  const [backup, setBackup] = useState(false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = String(new FormData(event.currentTarget).get("code"))
    const result = await run(() =>
      backup
        ? adminAuthClient.twoFactor.verifyBackupCode({ code })
        : adminAuthClient.twoFactor.verifyTotp({ code })
    )
    if (!result.error) await onVerified()
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      {backup ? (
        <Field
          key="backup"
          label="One of your backup codes"
          name="code"
          autoComplete="off"
          spellCheck={false}
        />
      ) : (
        <Field
          key="totp"
          label="Code from your authenticator app"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
        />
      )}
      {error && <FormMessage>{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {submitLabel}
      </Button>
      {allowBackupCode && (
        <Button
          type="button"
          variant="link"
          onClick={() => setBackup((current) => !current)}
        >
          {backup
            ? "Use the code from your authenticator app"
            : "Lost your authenticator? Use a backup code"}
        </Button>
      )}
    </form>
  )
}
