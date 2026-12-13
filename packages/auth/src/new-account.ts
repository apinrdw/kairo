import { APIError } from "better-auth/api"
import type { GenericEndpointContext } from "better-auth"

/**
 * Creates an email + password Account from a custom Admin endpoint (the setup wizard,
 * Staff invitations), since the Admin has public sign-up turned off. Throws 409
 * `ACCOUNT_EXISTS` when the email is taken: the person signs in to that Account instead.
 */
export async function createPasswordAccount(
  ctx: GenericEndpointContext,
  input: {
    email: string
    name: string
    password: string
    emailVerified: boolean
  }
) {
  const { minPasswordLength, maxPasswordLength } = ctx.context.password.config
  const { password } = input
  if (
    password.length < minPasswordLength ||
    password.length > maxPasswordLength
  ) {
    throw new APIError("BAD_REQUEST", {
      code: "INVALID_PASSWORD_LENGTH",
      message: `Use a password of ${minPasswordLength} to ${maxPasswordLength} characters.`,
    })
  }
  const email = input.email.toLowerCase()
  if (await ctx.context.internalAdapter.findUserByEmail(email)) {
    throw new APIError("CONFLICT", {
      code: "ACCOUNT_EXISTS",
      message: "An Account with this email exists. Sign in to it instead.",
    })
  }
  const user = await ctx.context.internalAdapter.createUser(
    { email, name: input.name, emailVerified: input.emailVerified },
    { method: "email-password" }
  )
  await ctx.context.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.context.password.hash(password),
  })
  return user
}
