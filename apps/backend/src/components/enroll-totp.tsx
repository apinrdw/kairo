import { useState } from "react"
import { renderSVG } from "uqr"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import {
  AuthPage,
  Field,
  FormMessage,
} from "@workspace/ui/components/auth-form"
import { TotpCodeForm } from "./totp-code-form"
import { useAuthAction } from "./use-auth-action"

/**
 * Enrolls TOTP for the signed-in Account (setup wizard, Staff invitations): password,
 * then the QR code and backup codes, then a code to confirm. Every Staff role sees
 * the backup codes before confirming.
 */
export function EnrollTotp({
  onEnrolled,
}: {
  onEnrolled: () => Promise<void>
}) {
  const { error, pending, run } = useAuthAction()
  const [secret, setSecret] = useState<{
    totpURI: string
    backupCodes: Array<string>
  } | null>(null)

  async function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const result = await run(() =>
      adminAuthClient.twoFactor.enable({
        password: String(form.get("password")),
      })
    )
    if (result.data && "totpURI" in result.data && result.data.totpURI) {
      setSecret({
        totpURI: result.data.totpURI,
        backupCodes: result.data.backupCodes,
      })
    }
  }

  if (!secret) {
    return (
      <AuthPage title="Turn on two-factor sign-in">
        <p className="text-sm">
          The Admin needs a code from an authenticator app at every sign-in.
          Confirm your password to start.
        </p>
        <form className="flex flex-col gap-4" onSubmit={onPassword}>
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
          />
          {error && <FormMessage>{error}</FormMessage>}
          <Button type="submit" disabled={pending}>
            Continue
          </Button>
        </form>
      </AuthPage>
    )
  }

  return (
    <AuthPage title="Scan this code">
      <div
        className="size-48 self-center"
        role="img"
        aria-label="QR code for your authenticator app"
        dangerouslySetInnerHTML={{ __html: renderSVG(secret.totpURI) }}
      />
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Backup codes</h2>
        <p className="text-sm">
          Each code signs you in once if you lose your authenticator. Store them
          somewhere safe; they won't be shown again.
        </p>
        <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
          {secret.backupCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </section>
      <TotpCodeForm
        submitLabel="I've saved my backup codes, confirm"
        onVerified={onEnrolled}
      />
    </AuthPage>
  )
}
