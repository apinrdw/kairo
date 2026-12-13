import type { EmailSender } from "./types"

export type { EmailMessage, EmailSender } from "./types"

export interface EmailEnv {
  /** Cloudflare Email Service `send_email` binding (set up in #11). */
  EMAIL?: SendEmail
  /** Sender address on the onboarded sending domain. */
  EMAIL_FROM?: string
  /** Any non-empty value prints emails to the console instead of sending them (local dev). */
  EMAIL_DEV_CONSOLE?: string
}

/** Picks the sender from env: console printing in local dev, the Email Service binding otherwise. */
export function createEmailSender(env: EmailEnv): EmailSender {
  if (env.EMAIL_DEV_CONSOLE) {
    return async (message) => {
      console.info(
        `[email] to=${message.to} subject=${message.subject}\n${message.text}`
      )
    }
  }
  const { EMAIL: binding, EMAIL_FROM: from } = env
  if (!binding || !from) {
    throw new Error(
      "EMAIL binding and EMAIL_FROM are required when EMAIL_DEV_CONSOLE is off"
    )
  }
  return async (message) => {
    await binding.send({ from: { email: from, name: "Kairo" }, ...message })
  }
}

export {
  resetPasswordEmail,
  staffInvitationEmail,
  verifyEmail,
} from "./templates"
