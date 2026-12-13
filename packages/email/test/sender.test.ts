import { env } from "cloudflare:workers"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createEmailSender, verifyEmail } from "../src"

const LINK = "https://shop.kairo.test/api/auth/verify-email?token=abc"

afterEach(() => vi.restoreAllMocks())

describe("sending auth email through Cloudflare Email Service", () => {
  it("delivers a verification email through the EMAIL binding from EMAIL_FROM", async () => {
    const send = vi.spyOn(env.EMAIL, "send")
    const sendEmail = createEmailSender(env)

    await sendEmail(verifyEmail({ to: "shopper@example.com", url: LINK }))

    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][0]).toMatchObject({
      from: { email: "no-reply@kairo.test", name: "Kairo" },
      to: "shopper@example.com",
      subject: "Verify your email for Kairo",
    })
  })

  it("surfaces a rejected send so the caller sees the failure", async () => {
    const sendEmail = createEmailSender({
      ...env,
      EMAIL_FROM: "someone-else@kairo.test",
    })

    await expect(
      sendEmail(verifyEmail({ to: "shopper@example.com", url: LINK }))
    ).rejects.toThrow()
  })

  it("refuses to start without the binding when console mode is off", () => {
    expect(() => createEmailSender({ EMAIL_FROM: env.EMAIL_FROM })).toThrow(
      /EMAIL binding/
    )
  })
})

describe("local development", () => {
  it("prints the email with its link to the console and sends nothing", async () => {
    const send = vi.spyOn(env.EMAIL, "send")
    const info = vi.spyOn(console, "info").mockImplementation(() => {})
    const sendEmail = createEmailSender({ ...env, EMAIL_DEV_CONSOLE: "1" })

    await sendEmail(verifyEmail({ to: "shopper@example.com", url: LINK }))

    expect(send).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledOnce()
    expect(info.mock.calls[0][0]).toContain("to=shopper@example.com")
    expect(info.mock.calls[0][0]).toContain(LINK)
  })
})
