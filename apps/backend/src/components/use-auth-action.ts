import { useState } from "react"

export type AuthResult = { error: { message?: string; code?: string } | null }

/** Runs an auth client call, tracking pending state and the error (message and code) to show. */
export function useAuthAction() {
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState<string | undefined>()
  const [pending, setPending] = useState(false)
  async function run<T extends AuthResult>(action: () => Promise<T>) {
    setPending(true)
    setError(null)
    setCode(undefined)
    const result = await action()
    setPending(false)
    if (result.error) {
      setError(result.error.message ?? "Something went wrong.")
      setCode(result.error.code)
    }
    return result
  }
  return { error, code, pending, run }
}
