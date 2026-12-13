import { useState } from "react"
import { useRouter } from "@tanstack/react-router"
import type { Result } from "@workspace/catalog"

export type RunCommand = (
  command: () => Promise<Result<unknown>>,
  /** Instead of reloading the route's data, e.g. leave a deleted thing's page. */
  onSuccess?: () => Promise<void>
) => Promise<boolean>

/**
 * Runs a catalog command, keeps its domain error for the screen to show,
 * and reloads the route's data (or calls `onSuccess`). Resolves to whether
 * the command succeeded.
 */
export function useCommand() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)

  const run: RunCommand = async (command, onSuccess) => {
    const result = await command()
    setError(result.ok ? null : result.error.message)
    await (result.ok && onSuccess ? onSuccess() : router.invalidate())
    return result.ok
  }

  return { error, run }
}
