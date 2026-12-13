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
    text: `Welcome to Kairo. Open this link to verify your email:\n\n${url}\n\nIf you didn't create a Kairo Account, ignore this email.`,
    html: `<p>Welcome to Kairo.</p><p><a href="${escapeHtml(url)}">Verify your email</a></p><p>If you didn't create a Kairo Account, ignore this email.</p>`,
  }
}

export function resetPasswordEmail({
  to,
  url,
}: {
  to: string
  url: string
}): EmailMessage {
  return {
    to,
    subject: "Reset your Kairo password",
    text: `Someone asked to reset the password for your Kairo Account. Open this link within an hour to choose a new one:\n\n${url}\n\nIf it wasn't you, ignore this email. Your password stays the same.`,
    html: `<p>Someone asked to reset the password for your Kairo Account.</p><p><a href="${escapeHtml(url)}">Choose a new password</a> (the link works for an hour)</p><p>If it wasn't you, ignore this email. Your password stays the same.</p>`,
  }
}

export function staffInvitationEmail({
  to,
  url,
  role,
}: {
  to: string
  url: string
  /** owner | manager | support */
  role: string
}): EmailMessage {
  return {
    to,
    subject: "You're invited to Kairo Admin",
    text: `You've been invited to join Kairo Admin as ${role}. Open this link within 7 days to accept:\n\n${url}\n\nIf you weren't expecting this, ignore this email.`,
    html: `<p>You've been invited to join Kairo Admin as <strong>${escapeHtml(role)}</strong>.</p><p><a href="${escapeHtml(url)}">Accept the Staff invitation</a> (the link works for 7 days)</p><p>If you weren't expecting this, ignore this email.</p>`,
  }
}
