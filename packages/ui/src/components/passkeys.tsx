import { useEffect, useState } from "react"
import { Button } from "./button"
import { FormMessage } from "./auth-form"

type AuthError = { message?: string; code?: string }

/** The parts of a Better Auth client with the passkey plugin that this section uses. */
export interface PasskeyClient {
  useListPasskeys: () => {
    data: Array<{ id: string; name?: string | null; createdAt: Date }> | null
    isPending: boolean
  }
  passkey: {
    addPasskey: (options: { name?: string }) => Promise<unknown>
    deletePasskey: (options: { id: string }) => Promise<unknown>
  }
}

/** The error of an auth client result, if any. */
function errorOf(result: unknown): AuthError | null {
  if (typeof result !== "object" || result === null) return null
  return "error" in result ? (result.error as AuthError | null) : null
}

/** An account page's passkey section: list, add and remove the signed-in person's passkeys. */
export function Passkeys({
  client,
  description,
}: {
  client: PasskeyClient
  description: string
}) {
  const { data: passkeys, isPending } = client.useListPasskeys()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function add() {
    setBusy(true)
    setError(null)
    const failure = errorOf(
      await client.passkey.addPasskey({ name: deviceName() })
    )
    setBusy(false)
    // Closing the browser's passkey prompt is not an error worth showing.
    if (failure && !isCancelled(failure)) {
      setError(failure.message ?? "Couldn't add the passkey.")
    }
  }

  async function remove(id: string) {
    setBusy(true)
    setError(null)
    const failure = errorOf(await client.passkey.deletePasskey({ id }))
    setBusy(false)
    if (failure) {
      setError(failure.message ?? "Couldn't remove the passkey.")
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="passkeys">
      <h2 id="passkeys" className="text-lg font-medium">
        Passkeys
      </h2>
      <p className="text-sm text-muted-foreground">{description}</p>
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

/**
 * A passkey as someone's first second factor (the Admin's setup wizard and Staff
 * invitations): adds a passkey for the signed-in person, then signs in with it, since
 * the session that enrolled it proved no factor yet. Two browser prompts.
 */
export function usePasskeyEnrollment(
  client: Pick<PasskeyClient, "passkey"> & {
    signIn: { passkey: (o: { autoFill: boolean }) => Promise<unknown> }
  },
  onSignedIn: () => unknown
) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function enroll() {
    setBusy(true)
    setError(null)
    const failure =
      errorOf(await client.passkey.addPasskey({ name: deviceName() })) ??
      errorOf(await client.signIn.passkey({ autoFill: false }))
    setBusy(false)
    if (!failure) await onSignedIn()
    else if (!isCancelled(failure)) {
      setError(failure.message ?? "Couldn't set up the passkey.")
    }
  }
  return { error, busy, enroll }
}

/** A label that helps people tell their passkeys apart, e.g. "Mac" or "iPhone". */
function deviceName() {
  const ua = navigator.userAgent
  for (const name of ["iPhone", "iPad", "Android", "Mac", "Windows", "Linux"]) {
    if (ua.includes(name === "Mac" ? "Macintosh" : name)) return name
  }
  return "Passkey"
}

/** The person closed the browser's passkey prompt (or autofill was superseded). */
function isCancelled(error: object) {
  return "code" in error && error.code === "AUTH_CANCELLED"
}

/** Whether this browser can offer passkeys in form autofill (conditional UI). */
async function passkeyAutofillAvailable() {
  if (!("PublicKeyCredential" in window)) return false
  if (!("isConditionalMediationAvailable" in PublicKeyCredential)) return false
  return PublicKeyCredential.isConditionalMediationAvailable()
}

/**
 * Passkey sign-in for a sign-in page: offers saved passkeys through browser autofill
 * as soon as the page loads, and returns `signIn` for a "Sign in with a passkey" button.
 */
export function usePasskeySignIn(
  client: {
    signIn: { passkey: (o: { autoFill: boolean }) => Promise<unknown> }
  },
  onSignedIn: () => unknown
) {
  const [error, setError] = useState<string | null>(null)

  async function signIn(autoFill: boolean) {
    setError(null)
    const failure = errorOf(await client.signIn.passkey({ autoFill }))
    if (!failure) await onSignedIn()
    else if (!isCancelled(failure)) {
      setError(failure.message ?? "Passkey sign-in failed.")
    }
  }

  useEffect(() => {
    void passkeyAutofillAvailable().then((available) => {
      if (available) void signIn(true)
    })
  }, [])

  return { error, signIn }
}
