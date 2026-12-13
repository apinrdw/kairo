export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
}

export type EmailSender = (message: EmailMessage) => Promise<void>
