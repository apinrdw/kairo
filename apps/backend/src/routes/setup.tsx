import { useState } from "react"
import { createFileRoute, notFound, useRouter } from "@tanstack/react-router"
import { renderSVG } from "uqr"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import {
  AuthPage,
  Field,
  FormMessage,
} from "@workspace/ui/components/auth-form"
import { TotpCodeForm } from "@/components/totp-code-form"
import { useAuthAction } from "@/components/use-auth-action"
import { getSetupStage } from "@/server/staff"

export const Route = createFileRoute("/setup")({
  beforeLoad: ({ context }) => {
    // Once an Owner exists, the wizard is gone.
    if (!context.gate.setupOpen) throw notFound()
  },
  loader: () => getSetupStage(),
  component: Setup,
})

// The token is asked for once and kept for this tab, so the wizard survives the
// email verification round trip. It is checked again when setup completes.
const TOKEN_KEY = "kairo-setup-token"
function savedToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? ""
  } catch {
    return ""
  }
}
function saveToken(token: string) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
  } catch {
    // Without storage the last step asks for the token again.
  }
}

function Setup() {
  const stage = Route.useLoaderData()
  if (stage === "enroll") return <EnrollTotp />
  if (stage === "complete") return <Complete />
  return <CreateAccount />
}

/** Step 1: setup token, then a new Account (or sign in to an existing one). */
function CreateAccount() {
  const router = useRouter()
  const { error, pending, run } = useAuthAction()
  const [mode, setMode] = useState<"sign-up" | "sign-in" | "code">("sign-up")
  const [sentTo, setSentTo] = useState<string | null>(null)

  if (sentTo) {
    return (
      <AuthPage title="Check your email">
        <p>
          We sent a verification link to <strong>{sentTo}</strong>. Open it in
          this browser to continue setting up Kairo Admin.
        </p>
      </AuthPage>
    )
  }

  async function onSignUp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const setupToken = String(form.get("setupToken"))
    const email = String(form.get("email"))
    saveToken(setupToken)
    const result = await run(() =>
      adminAuthClient.staff.setup.signUp({
        setupToken,
        name: String(form.get("name")),
        email,
        password: String(form.get("password")),
      })
    )
    if (result.error?.code === "ACCOUNT_EXISTS") setMode("sign-in")
    else if (!result.error) setSentTo(email)
  }

  async function onSignIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email"))
    const result = await run(() =>
      adminAuthClient.signIn.email({
        email,
        password: String(form.get("password")),
        callbackURL: "/setup",
      })
    )
    if (result.error?.code === "EMAIL_NOT_VERIFIED") setSentTo(email)
    else if (result.data && "twoFactorRedirect" in result.data) setMode("code")
    else if (!result.error) await router.invalidate()
  }

  if (mode === "code") {
    return (
      <AuthPage title="Enter your code">
        <TotpCodeForm
          submitLabel="Verify"
          onVerified={() => router.invalidate()}
        />
      </AuthPage>
    )
  }

  if (mode === "sign-in") {
    return (
      <AuthPage title="Sign in to your Account">
        <p className="text-sm">
          An Account with this email already exists. Sign in to make it the
          Owner.
        </p>
        <form className="flex flex-col gap-4" onSubmit={onSignIn}>
          <Field label="Email" name="email" type="email" autoComplete="email" />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
          />
          {error && <FormMessage>{error}</FormMessage>}
          <Button type="submit" disabled={pending}>
            Sign in
          </Button>
        </form>
      </AuthPage>
    )
  }

  return (
    <AuthPage title="Set up Kairo Admin">
      <p className="text-sm">
        Create the first Owner. You need the setup token from the deployment's
        secrets.
      </p>
      <form className="flex flex-col gap-4" onSubmit={onSignUp}>
        <Field
          label="Setup token"
          name="setupToken"
          type="password"
          autoComplete="off"
          defaultValue={savedToken()}
        />
        <Field label="Name" name="name" autoComplete="name" />
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Continue
        </Button>
      </form>
    </AuthPage>
  )
}

/** Step 2: enroll TOTP. The Owner sees the backup codes before confirming a code. */
function EnrollTotp() {
  const router = useRouter()
  const { error, pending, run } = useAuthAction()
  const [secret, setSecret] = useState<{
    totpURI: string
    backupCodes: Array<string>
  } | null>(null)

  async function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const result = await run(() =>
      adminAuthClient.twoFactor.enable({
        password: String(form.get("password")),
      })
    )
    if (result.data && "totpURI" in result.data && result.data.totpURI) {
      setSecret({
        totpURI: result.data.totpURI,
        backupCodes: result.data.backupCodes,
      })
    }
  }

  if (!secret) {
    return (
      <AuthPage title="Turn on two-factor sign-in">
        <p className="text-sm">
          The Admin needs a code from an authenticator app at every sign-in.
          Confirm your password to start.
        </p>
        <form className="flex flex-col gap-4" onSubmit={onPassword}>
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
          />
          {error && <FormMessage>{error}</FormMessage>}
          <Button type="submit" disabled={pending}>
            Continue
          </Button>
        </form>
      </AuthPage>
    )
  }

  return (
    <AuthPage title="Scan this code">
      <div
        className="size-48 self-center"
        role="img"
        aria-label="QR code for your authenticator app"
        dangerouslySetInnerHTML={{ __html: renderSVG(secret.totpURI) }}
      />
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Backup codes</h2>
        <p className="text-sm">
          Each code signs you in once if you lose your authenticator. Store them
          somewhere safe; they won't be shown again.
        </p>
        <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
          {secret.backupCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </section>
      <TotpCodeForm
        submitLabel="I've saved my backup codes, confirm"
        onVerified={() => router.invalidate()}
      />
    </AuthPage>
  )
}

/** Step 3: the Account becomes the Owner. */
function Complete() {
  const router = useRouter()
  const { error, pending, run } = useAuthAction()

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const setupToken = String(form.get("setupToken"))
    saveToken(setupToken)
    const result = await run(() =>
      adminAuthClient.staff.setup.complete({ setupToken })
    )
    if (!result.error) await router.navigate({ to: "/" })
  }

  return (
    <AuthPage title="Finish setup">
      <p className="text-sm">
        Two-factor sign-in is on. Confirm the setup token to become the Owner.
      </p>
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field
          label="Setup token"
          name="setupToken"
          type="password"
          autoComplete="off"
          defaultValue={savedToken()}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          Become Owner
        </Button>
      </form>
    </AuthPage>
  )
}
