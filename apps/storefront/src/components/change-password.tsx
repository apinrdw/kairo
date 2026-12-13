import { useState } from "react"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { Field, FormMessage } from "@/components/auth-form"

/**
 * The Account page's "Change password" section (spec 0001, "Account page"). Asks for
 * the current password and signs the Account out of its other Storefront sessions.
 */
export function ChangePassword() {
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const newPassword = String(form.get("newPassword"))
    setDone(false)
    if (newPassword !== String(form.get("confirm"))) {
      setError("The new passwords don't match.")
      return
    }
    setPending(true)
    setError(null)
    const result = await storefrontAuthClient.changePassword({
      currentPassword: String(form.get("currentPassword")),
      newPassword,
      revokeOtherSessions: true,
    })
    setPending(false)
    if (result.error) {
      setError(
        result.error.code === "INVALID_PASSWORD"
          ? "Your current password isn't right."
          : (result.error.message ?? "Couldn't change the password.")
      )
      return
    }
    formElement.reset()
    setDone(true)
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">Change password</h2>
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field
          label="Current password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
        />
        <Field
          label="New password"
          name="newPassword"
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
        {done && (
          <p role="status" className="text-sm">
            Password changed. Your other Storefront sessions are signed out.
          </p>
        )}
        <Button type="submit" variant="outline" disabled={pending}>
          Change password
        </Button>
      </form>
    </section>
  )
}
