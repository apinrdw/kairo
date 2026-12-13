import { isAPIError } from "better-auth/api"
import { fail, ok } from "../result"
import type { Result } from "../result"
import type { StaffAuth } from "./index"

/** A Staff account as the Staff screen lists it. */
export interface StaffAccount {
  id: string
  name: string
  email: string
  mustChangePassword: boolean
}

export interface NewStaff {
  name: string
  email: string
  password: string
}

/** Better Auth's default minimum, which its own password endpoints enforce. */
const MIN_PASSWORD_LENGTH = 8

const passwordTooShort = () =>
  fail({
    code: "invalid-staff-password",
    message: `A Staff password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
  })

/** Better Auth returns additional fields, but its types don't list them. */
function toStaffAccount(user: {
  id: string
  name: string
  email: string
}): StaffAccount {
  const { mustChangePassword } = user as { mustChangePassword?: boolean }
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mustChangePassword: Boolean(mustChangePassword),
  }
}

/**
 * Creates a Staff account through the admin plugin's createUser. With
 * `headers` the call runs as that signed-in Staff member (permission checked);
 * without, it is a trusted server-side call (the seed command).
 */
export async function createStaffAccount(
  auth: StaffAuth,
  input: NewStaff,
  options: { mustChangePassword: boolean; headers?: Headers }
): Promise<Result<StaffAccount>> {
  if (input.password.length < MIN_PASSWORD_LENGTH) return passwordTooShort()
  try {
    const { user } = await auth.api.createUser({
      headers: options.headers,
      body: {
        ...input,
        data: { mustChangePassword: options.mustChangePassword },
      },
    })
    return ok(toStaffAccount(user))
  } catch (error) {
    if (
      isAPIError(error) &&
      error.body?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
    ) {
      return fail({
        code: "staff-email-taken",
        email: input.email,
        message: `A Staff account for ${input.email} already exists.`,
      })
    }
    throw error
  }
}

/**
 * Staff management for the signed-in Staff member whose session cookie is in
 * `headers`. Every call goes through Better Auth's admin plugin as that
 * Staff member, so the plugin's own checks (session, role) still apply.
 */
export function staffAccounts(auth: StaffAuth, headers: Headers) {
  return {
    async listStaff(): Promise<Array<StaffAccount>> {
      const { users } = await auth.api.listUsers({
        headers,
        query: { sortBy: "createdAt", sortDirection: "asc" },
      })
      return users.map(toStaffAccount)
    },

    /** Adds a Staff member who must replace `password` at first sign-in. */
    addStaff(input: NewStaff): Promise<Result<StaffAccount>> {
      return createStaffAccount(auth, input, {
        mustChangePassword: true,
        headers,
      })
    },

    /**
     * Removes another Staff member's access: deletes their account, which
     * ends their sessions, so they can no longer sign in.
     */
    async removeStaff(input: { id: string }): Promise<Result<null>> {
      try {
        await auth.api.removeUser({ headers, body: { userId: input.id } })
        return ok(null)
      } catch (error) {
        const code = isAPIError(error) ? error.body?.code : undefined
        if (code === "YOU_CANNOT_REMOVE_YOURSELF") {
          return fail({
            code: "cannot-remove-self",
            message: "You can't remove your own access.",
          })
        }
        if (code === "USER_NOT_FOUND") {
          return fail({
            code: "staff-not-found",
            id: input.id,
            message: "That Staff member no longer exists.",
          })
        }
        throw error
      }
    },

    /** Replaces the signed-in Staff member's password and clears the flag. */
    async changeOwnPassword(input: {
      currentPassword: string
      newPassword: string
    }): Promise<Result<null>> {
      if (input.newPassword.length < MIN_PASSWORD_LENGTH) {
        return passwordTooShort()
      }
      try {
        const { user } = await auth.api.changePassword({
          headers,
          body: { ...input, revokeOtherSessions: false },
        })
        const { internalAdapter } = await auth.$context
        await internalAdapter.updateUser(user.id, { mustChangePassword: false })
        return ok(null)
      } catch (error) {
        if (isAPIError(error) && error.body?.code === "INVALID_PASSWORD") {
          return fail({
            code: "wrong-current-password",
            message: "The current password is wrong.",
          })
        }
        throw error
      }
    },
  }
}

export type StaffAccounts = ReturnType<typeof staffAccounts>
