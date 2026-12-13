import { useState } from "react"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { FormMessage } from "@/components/auth-form"

/** The account page's passkey section: list, add and remove the Customer's passkeys. */
export function Passkeys() {
  const { data: passkeys, isPending } = storefrontAuthClient.useListPasskeys()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function add() {
    setBusy(true)
    setError(null)
    const result = await storefrontAuthClient.passkey.addPasskey({
      name: deviceName(),
    })
    setBusy(false)
    // Closing the browser's passkey prompt is not an error worth showing.
    if (result.error && !isCancelled(result.error)) {
      setError(result.error.message ?? "Couldn't add the passkey.")
    }
  }

  async function remove(id: string) {
    setBusy(true)
    setError(null)
    const result = await storefrontAuthClient.passkey.deletePasskey({ id })
    setBusy(false)
    if (result.error) {
      setError(result.error.message ?? "Couldn't remove the passkey.")
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="passkeys">
      <h2 id="passkeys" className="text-lg font-medium">
        Passkeys
      </h2>
      <p className="text-sm text-muted-foreground">
        Sign in with your fingerprint, face or screen lock instead of a
        password.
      </p>
      {isPending ? null : passkeys?.length ? (
        <ul className="flex flex-col divide-y rounded-lg border">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <span>
                {passkey.name || "Passkey"}
                <span className="block text-xs text-muted-foreground">
                  Added {new Date(passkey.createdAt).toLocaleDateString()}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => remove(passkey.id)}
                aria-label={`Remove ${passkey.name || "passkey"}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">You haven't added a passkey yet.</p>
      )}
      {error && <FormMessage>{error}</FormMessage>}
      <Button variant="outline" disabled={busy} onClick={add}>
        Add a passkey
      </Button>
    </section>
  )
}

/** A label that helps the Customer tell their passkeys apart, e.g. "Mac" or "iPhone". */
function deviceName() {
  const ua = navigator.userAgent
  for (const name of ["iPhone", "iPad", "Android", "Mac", "Windows", "Linux"]) {
    if (ua.includes(name === "Mac" ? "Macintosh" : name)) return name
  }
  return "Passkey"
}

/** The Customer closed the browser's passkey prompt (or autofill was superseded). */
export function isCancelled(error: object) {
  return "code" in error && error.code === "AUTH_CANCELLED"
}
