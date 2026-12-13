import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import {
  AuthPage,
  Field,
  FormMessage,
} from "@workspace/ui/components/auth-form"
import { usePasskeySignIn } from "@workspace/ui/components/passkeys"
import { EnrollSecondFactor } from "@/components/enroll-second-factor"
import { GoogleButton, googleErrorMessage } from "@/components/google-button"
import { TotpCodeForm } from "@/components/totp-code-form"
import { useAuthAction } from "@/components/use-auth-action"
import { getEnrollment } from "@/server/staff"

export const Route = createFileRoute("/sign-in")({
  // step=totp: Google sign-in came back and the TOTP code is next.
  // error=…: Google sign-in failed (Better Auth's OAuth error code).
  validateSearch: (
    search: Record<string, unknown>
  ): { step?: "totp"; error?: string } => ({
    ...(search.step === "totp" ? { step: "totp" } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
  // A Staff member signed in without any second factor (Google, or after an Owner
  // reset their factors) enrolls one here.
  loader: () => getEnrollment(),
  component: SignIn,
})

/**
 * Admin sign-in: email + password or Google, then the TOTP code from an
 * authenticator app; or a passkey alone. A Staff member with no second factor left
 * (an Owner reset them) enrolls TOTP after the password instead.
 */
function SignIn() {
  const router = useRouter()
  const search = Route.useSearch()
  const [enrollment, setEnrollment] = useState<{
    hasPassword: boolean
  } | null>(Route.useLoaderData())
  const [step, setStep] = useState<"password" | "totp">(
    search.step ?? "password"
  )
  const { error, pending, run } = useAuthAction()
  const googleError = googleErrorMessage(search.error)
  // The root route decides where a session goes: home, no Admin access, or back here.
  const enter = () => router.navigate({ to: "/" })
  const passkey = usePasskeySignIn(adminAuthClient, enter)

  async function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const result = await run(() =>
      adminAuthClient.signIn.email({
        email: String(form.get("email")),
        password: String(form.get("password")),
      })
    )
    if (result.error) return
    if ("twoFactorRedirect" in result.data) return setStep("totp")
    const needed = await getEnrollment()
    if (needed) setEnrollment(needed)
    else await enter()
  }

  if (enrollment) {
    return (
      <EnrollSecondFactor
        onEnrolled={enter}
        hasPassword={enrollment.hasPassword}
      />
    )
  }

  if (step === "totp") {
    return (
      <AuthPage title="Enter your code">
        <TotpCodeForm submitLabel="Verify" onVerified={enter} allowBackupCode />
      </AuthPage>
    )
  }

  return (
    <AuthPage title="Sign in to Kairo Admin">
      <form className="flex flex-col gap-4" onSubmit={onPassword}>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="username webauthn"
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
        />
        {(error ?? googleError) && (
          <FormMessage>{error ?? googleError}</FormMessage>
        )}
        <Button type="submit" disabled={pending}>
          Continue
        </Button>
        <GoogleButton />
      </form>
      {passkey.error && <FormMessage>{passkey.error}</FormMessage>}
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => void passkey.signIn(false)}
      >
        Sign in with a passkey
      </Button>
    </AuthPage>
  )
}
