import { useState } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage, Field, FormMessage } from "@/components/auth-form"
import { GoogleButton } from "@/components/google-button"

export const Route = createFileRoute("/sign-up")({ component: SignUp })

function SignUp() {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (sentTo) {
    return (
      <AuthPage title="Check your email">
        <p>
          We sent a verification link to <strong>{sentTo}</strong>. Open it to
          finish creating your account.
        </p>
      </AuthPage>
    )
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email"))
    setPending(true)
    setError(null)
    const result = await storefrontAuthClient.signUp.email({
      name: String(form.get("name")),
      email,
      password: String(form.get("password")),
      callbackURL: "/account",
    })
    setPending(false)
    if (result.error) setError(result.error.message ?? "Sign-up failed.")
    else setSentTo(email)
  }

  return (
    <AuthPage title="Create your account">
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field label="Name" name="name" autoComplete="name" />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Create account
        </Button>
      </form>
      <GoogleButton label="Sign up with Google" />
      <p className="text-sm">
        Already have an account? <Link to="/sign-in">Sign in</Link>
      </p>
    </AuthPage>
  )
}
