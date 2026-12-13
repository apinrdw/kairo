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
import { TotpCodeForm } from "@/components/totp-code-form"
import { useAuthAction } from "@/components/use-auth-action"

export const Route = createFileRoute("/sign-in")({ component: SignIn })

/** Admin sign-in: email + password, then the TOTP code; or a passkey alone. */
function SignIn() {
  const router = useRouter()
  const [step, setStep] = useState<"password" | "totp">("password")
  const { error, pending, run } = useAuthAction()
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
    if ("twoFactorRedirect" in result.data) setStep("totp")
    else await enter()
  }

  if (step === "totp") {
    return (
      <AuthPage title="Enter your code">
        <TotpCodeForm submitLabel="Verify" onVerified={enter} />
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
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Continue
        </Button>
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
