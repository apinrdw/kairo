import type { EmailMessage } from "./types"

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

export function verifyEmail({
  to,
  url,
}: {
  to: string
  url: string
}): EmailMessage {
  return {
    to,
    subject: "Verify your email for Kairo",
    text: `Welcome to Kairo. Open this link to verify your email:\n\n${url}\n\nIf you didn't create a Kairo account, ignore this email.`,
    html: `<p>Welcome to Kairo.</p><p><a href="${escapeHtml(url)}">Verify your email</a></p><p>If you didn't create a Kairo account, ignore this email.</p>`,
  }
}
