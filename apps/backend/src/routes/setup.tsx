import { useState } from "react"
import { createFileRoute, notFound, useRouter } from "@tanstack/react-router"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import {
  AuthPage,
  Field,
  FormMessage,
} from "@workspace/ui/components/auth-form"
import { usePasskeySignIn } from "@workspace/ui/components/passkeys"
import { EnrollSecondFactor } from "@/components/enroll-second-factor"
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
  const router = useRouter()
  if (stage === "enroll")
    return <EnrollSecondFactor onEnrolled={() => router.invalidate()} />
  if (stage === "complete") return <Complete />
  // A factor is enrolled but this session didn't prove it: sign in again with it.
  if (stage === "verify") return <CreateAccount initialMode="verify" />
  return <CreateAccount initialMode="sign-up" />
}

/**
 * Step 1: setup token, then a new Account (or sign in to an existing one). Also the
 * "sign in again" step for an Account whose factor this session hasn't proved.
 */
function CreateAccount({ initialMode }: { initialMode: "sign-up" | "verify" }) {
  const router = useRouter()
  const { error, pending, run } = useAuthAction()
  const [mode, setMode] = useState<"sign-up" | "sign-in" | "code">(
    initialMode === "verify" ? "sign-in" : "sign-up"
  )
  const passkey = usePasskeySignIn(adminAuthClient, () => router.invalidate())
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
          {initialMode === "verify"
            ? "Your second factor is set up. Sign in with it to continue."
            : "An Account with this email already exists. Sign in to make it the Owner."}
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
        {passkey.error && <FormMessage>{passkey.error}</FormMessage>}
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => void passkey.signIn(false)}
        >
          Sign in with a passkey
        </Button>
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
