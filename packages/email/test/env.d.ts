declare global {
  namespace Cloudflare {
    interface Env {
      EMAIL: SendEmail
      EMAIL_FROM: string
    }
  }
}

export {}
