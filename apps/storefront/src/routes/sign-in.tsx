import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage, Field, FormMessage } from "@/components/auth-form"
import { GoogleButton, googleErrorMessage } from "@/components/google-button"

export const Route = createFileRoute("/sign-in")({
  // Set by Better Auth when a Google round trip fails.
  validateSearch: (search): { error?: string } => ({
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: SignIn,
})

function SignIn() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const [error, setError] = useState<string | null>(
    googleErrorMessage(search.error)
  )
  const [pending, setPending] = useState(false)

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
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Sign in
        </Button>
      </form>
      <GoogleButton label="Sign in with Google" />
      <p className="text-sm">
        New to Kairo? <Link to="/sign-up">Create an account</Link>
      </p>
    </AuthPage>
  )
}
