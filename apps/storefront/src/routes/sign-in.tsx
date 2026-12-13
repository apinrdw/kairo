import { useEffect, useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage, Field, FormMessage } from "@/components/auth-form"
import { GoogleButton, googleErrorMessage } from "@/components/google-button"
import { isCancelled } from "@/components/passkeys"

export const Route = createFileRoute("/sign-in")({
  validateSearch: (
    search: Record<string, unknown>
  ): { reset?: true; error?: string } => ({
    ...(search.reset === true || search.reset === "true"
      ? { reset: true as const }
      : {}),
    // Set by Better Auth when a Google round trip fails.
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
  component: SignIn,
})

function SignIn() {
  const { reset, error: googleError } = Route.useSearch()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(
    googleErrorMessage(googleError)
  )
  const [pending, setPending] = useState(false)

  async function signInWithPasskey(autoFill: boolean) {
    const result = await storefrontAuthClient.signIn.passkey({ autoFill })
    if (!result.error) {
      await navigate({ to: "/account" })
    } else if (!isCancelled(result.error)) {
      setError(result.error.message ?? "Passkey sign-in failed.")
    }
  }

  // Browser autofill: offers saved passkeys in the email field's suggestions.
  useEffect(() => {
    void autofillAvailable().then((available) => {
      if (available) void signInWithPasskey(true)
    })
  }, [])

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(null)
    const result = await storefrontAuthClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
      callbackURL: "/account",
    })
    setPending(false)
    if (!result.error) {
      await navigate({ to: "/account" })
    } else if (result.error.code === "EMAIL_NOT_VERIFIED") {
      setError(
        "Verify your email before signing in. We've sent you a new verification link."
      )
    } else {
      setError(result.error.message ?? "Sign-in failed.")
    }
  }

  return (
    <AuthPage title="Sign in">
      {reset && (
        <p role="status" className="text-sm">
          Your password has been changed and you've been signed out everywhere.
          Sign in with your new password.
        </p>
      )}
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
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
        <Link to="/forgot-password" className="text-sm">
          Forgot your password?
        </Link>
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Sign in
        </Button>
      </form>
      <GoogleButton label="Sign in with Google" />
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          setError(null)
          void signInWithPasskey(false)
        }}
      >
        Sign in with a passkey
      </Button>
      <p className="text-sm">
        New to Kairo? <Link to="/sign-up">Create an account</Link>
      </p>
    </AuthPage>
  )
}

/** Whether this browser can offer passkeys in form autofill (conditional UI). */
async function autofillAvailable() {
  if (!("PublicKeyCredential" in window)) return false
  if (!("isConditionalMediationAvailable" in PublicKeyCredential)) return false
  return PublicKeyCredential.isConditionalMediationAvailable()
}
