import { useState } from "react"
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage, Field, FormMessage } from "@/components/auth-form"

/** The emailed link redirects here with `?token=…`, or `?error=INVALID_TOKEN` once used or expired. */
export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === "string" ? { token: search.token } : {},
  component: ResetPassword,
})

function ResetPassword() {
  const { token } = Route.useSearch()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (!token) return <InvalidLink />

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const newPassword = String(form.get("password"))
    if (newPassword !== String(form.get("confirm"))) {
      setError("The passwords don't match.")
      return
    }
    setPending(true)
    setError(null)
    const result = await storefrontAuthClient.resetPassword({
      newPassword,
      token,
    })
    setPending(false)
    if (!result.error) {
      await navigate({ to: "/sign-in", search: { reset: true } })
    } else if (result.error.code === "INVALID_TOKEN") {
      await navigate({ to: "/reset-password", search: {} })
    } else {
      setError(result.error.message ?? "Couldn't reset the password.")
    }
  }

  return (
    <AuthPage title="Choose a new password">
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        <Field
          label="Confirm new password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Set new password
        </Button>
      </form>
    </AuthPage>
  )
}

function InvalidLink() {
  return (
    <AuthPage title="This link doesn't work">
      <p className="text-sm">Reset links work once and expire after an hour.</p>
      <p className="text-sm">
        <Link to="/forgot-password">Ask for a new link</Link>
      </p>
    </AuthPage>
  )
}
