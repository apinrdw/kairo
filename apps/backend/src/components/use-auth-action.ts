import { useState } from "react"

export type AuthResult = { error: { message?: string; code?: string } | null }

/** Runs an auth client call, tracking pending state and the error message to show. */
export function useAuthAction() {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function run<T extends AuthResult>(action: () => Promise<T>) {
    setPending(true)
    setError(null)
    const result = await action()
    setPending(false)
    if (result.error) setError(result.error.message ?? "Something went wrong.")
    return result
  }
  return { error, pending, run }
}
