import { useState } from "react"
import { renderSVG } from "uqr"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import {
  AuthPage,
  Field,
  FormMessage,
} from "@workspace/ui/components/auth-form"
import { usePasskeyEnrollment } from "@workspace/ui/components/passkeys"
import { TotpCodeForm } from "./totp-code-form"
import { useAuthAction } from "./use-auth-action"

/**
 * Enrolls the signed-in Account's first second factor (setup wizard, Staff
 * invitations, after an Owner reset the factors), TOTP or a passkey (spec 0001).
 * TOTP: password (skipped for an Account without one, e.g. Google only), then the QR
 * code and backup codes, then a code to confirm; every Staff role sees the backup
 * codes. Passkey: add one, then sign in with it.
 */
export function EnrollSecondFactor({
  onEnrolled,
  hasPassword = true,
}: {
  onEnrolled: () => Promise<void>
  hasPassword?: boolean
}) {
  const { error, pending, run } = useAuthAction()
  const passkey = usePasskeyEnrollment(adminAuthClient, onEnrolled)
  const [secret, setSecret] = useState<{
    totpURI: string
    backupCodes: Array<string>
  } | null>(null)

  async function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = form.get("password")
    const result = await run(() =>
      adminAuthClient.twoFactor.enable(
        password === null ? {} : { password: String(password) }
      )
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
          The Admin needs a second factor at every sign-in: a code from an
          authenticator app, or a passkey.
        </p>
        <h2 className="font-medium">Authenticator app</h2>
        {hasPassword && (
          <p className="text-sm">Confirm your password to start.</p>
        )}
        <form className="flex flex-col gap-4" onSubmit={onPassword}>
          {hasPassword && (
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
            />
          )}
          {error && <FormMessage>{error}</FormMessage>}
          <Button type="submit" disabled={pending || passkey.busy}>
            Set up an authenticator app
          </Button>
        </form>
        <h2 className="font-medium">Passkey</h2>
        <p className="text-sm">
          Use your fingerprint, face or screen lock instead. Your browser asks
          twice: once to create the passkey, once to sign in with it.
        </p>
        {passkey.error && <FormMessage>{passkey.error}</FormMessage>}
        <Button
          variant="outline"
          disabled={pending || passkey.busy}
          onClick={() => void passkey.enroll()}
        >
          Use a passkey
        </Button>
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
