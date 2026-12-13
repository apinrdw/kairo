// The Email Service binding and sender address both apps bind, per mode (spec
// 0001, #11). Each app's cloudflare.config.ts spreads these into its Worker's
// `env`, next to catalogBindings.
//
// Sending to any recipient needs Workers Paid and an onboarded sending domain
// (Compute > Email Service > Email Sending). The allow-list keeps a bug from
// sending as any other address. Local dev sets EMAIL_DEV_CONSOLE in .dev.vars,
// so emails are printed and the binding is never used.

// Placeholder until the sending domain is onboarded: replace it in every mode
// before Staff invitations or Customer emails have to arrive.
const senders: Record<string, string> = {
  production: "no-reply@kairo.invalid",
  staging: "no-reply@kairo.invalid",
}

const LOCAL_SENDER = "no-reply@kairo.test"

export function emailBindings(mode: string | undefined) {
  const from = (mode && senders[mode]) || LOCAL_SENDER
  return {
    EMAIL: { type: "send-email" as const, allowedSenderAddresses: [from] },
    EMAIL_FROM: { type: "text" as const, value: from },
  }
}
