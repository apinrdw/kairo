import { useState } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage, Field, FormMessage } from "@/components/auth-form"

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPassword,
})

function ForgotPassword() {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get("email"))
    setPending(true)
    setError(null)
    const result = await storefrontAuthClient.requestPasswordReset({
      email,
      redirectTo: "/reset-password",
    })
    setPending(false)
    if (result.error) {
      setError(result.error.message ?? "Couldn't send the reset link.")
    } else {
      setSentTo(email)
    }
  }

  if (sentTo) {
    return (
      <AuthPage title="Check your email">
        <p className="text-sm">
          If {sentTo} has a Kairo Account, we've sent it a link to reset the
          password. The link works for an hour.
        </p>
        <p className="text-sm">
          <Link to="/sign-in">Back to sign in</Link>
        </p>
      </AuthPage>
    )
  }

  return (
    <AuthPage title="Reset your password">
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field label="Email" name="email" type="email" autoComplete="email" />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Send reset link
        </Button>
      </form>
      <p className="text-sm">
        Remembered it? <Link to="/sign-in">Sign in</Link>
      </p>
    </AuthPage>
  )
}
