import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import {
  AuthPage,
  Field,
  FormMessage,
} from "@workspace/ui/components/auth-form"
import { EnrollSecondFactor } from "@/components/enroll-second-factor"
import { usePasskeySignIn } from "@workspace/ui/components/passkeys"
import { GoogleButton, googleErrorMessage } from "@/components/google-button"
import { TotpCodeForm } from "@/components/totp-code-form"
import { useAuthAction } from "@/components/use-auth-action"
import { getInvitationStage } from "@/server/invitations"

export const Route = createFileRoute("/invitations/$token")({
  // error=…: a Google sign-in from this page failed (Better Auth's OAuth error code).
  validateSearch: (search: Record<string, unknown>): { error?: string } =>
    typeof search.error === "string" ? { error: search.error } : {},
  loader: ({ params }) => getInvitationStage({ data: { token: params.token } }),
  component: Invitation,
})

const CLOSED: Record<string, { title: string; body: string }> = {
  accepted: {
    title: "Invitation already used",
    body: "This Staff invitation has already been accepted. Sign in to the Admin instead.",
  },
  revoked: {
    title: "Invitation revoked",
    body: "An Owner revoked this Staff invitation. Ask them for a new one.",
  },
  expired: {
    title: "Invitation expired",
    body: "Invitations work for 7 days. Ask an Owner for a new one.",
  },
}

/**
 * A Staff invitation link: sign in or sign up with the invited email, enroll TOTP or
 * a passkey,
 * then accept to turn the Staff role on. The server checks every step again.
 */
function Invitation() {
  const data = Route.useLoaderData()
  const { invitation, stage } = data
  const { token } = Route.useParams()
  const router = useRouter()
  const refresh = () => router.invalidate()

  if (!invitation) {
    return (
      <AuthPage title="Invitation not found">
        <p>
          This Staff invitation link isn't valid. Check that you copied all of
          it.
        </p>
      </AuthPage>
    )
  }
  if (invitation.status !== "pending") {
    const closed = CLOSED[invitation.status]
    return (
      <AuthPage title={closed.title}>
        <p>{closed.body}</p>
      </AuthPage>
    )
  }
  if (stage === "wrong-account") {
    return <WrongAccount email={invitation.email} onSignedOut={refresh} />
  }
  if (data.stage === "enroll") {
    return (
      <EnrollSecondFactor onEnrolled={refresh} hasPassword={data.hasPassword} />
    )
  }
  if (stage === "accept") {
    return <Accept token={token} role={invitation.role} />
  }
  return (
    <SignInOrUp token={token} email={invitation.email} onSignedIn={refresh} />
  )
}

/** Sign up with the invited email, or sign in to the Account that already has it. */
function SignInOrUp({
  token,
  email,
  onSignedIn,
}: {
  token: string
  email: string
  onSignedIn: () => Promise<void>
}) {
  const { error, pending, run } = useAuthAction()
  const [mode, setMode] = useState<"sign-up" | "sign-in" | "code">("sign-up")
  const [checkEmail, setCheckEmail] = useState(false)

  async function signIn(password: string) {
    const result = await run(() =>
      adminAuthClient.signIn.email({
        email,
        password,
        callbackURL: `/invitations/${token}`,
      })
    )
    if (result.error?.code === "EMAIL_NOT_VERIFIED") setCheckEmail(true)
    else if (result.data && "twoFactorRedirect" in result.data) setMode("code")
    else if (!result.error) await onSignedIn()
  }

  async function onSignUp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get("password"))
    const result = await run(() =>
      adminAuthClient.staff.invitations.signUp({
        token,
        name: String(form.get("name")),
        password,
      })
    )
    if (result.error?.code === "ACCOUNT_EXISTS") setMode("sign-in")
    else if (!result.error) await signIn(password)
  }

  async function onSignIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await signIn(String(new FormData(event.currentTarget).get("password")))
  }

  if (checkEmail) {
    return (
      <AuthPage title="Check your email">
        <p>
          We sent a verification link to <strong>{email}</strong>. Open it in
          this browser to continue.
        </p>
      </AuthPage>
    )
  }

  if (mode === "code") {
    return (
      <AuthPage title="Enter your code">
        <TotpCodeForm
          submitLabel="Verify"
          onVerified={onSignedIn}
          allowBackupCode
        />
      </AuthPage>
    )
  }

  const signingUp = mode === "sign-up"
  return (
    <AuthPage title="Join Kairo Admin">
      <p className="text-sm">
        This Staff invitation is for <strong>{email}</strong>.{" "}
        {signingUp
          ? "Create your Account, or sign in if you already have one."
          : "Sign in to your Account."}
      </p>
      <form
        className="flex flex-col gap-4"
        onSubmit={signingUp ? onSignUp : onSignIn}
      >
        {signingUp && <Field label="Name" name="name" autoComplete="name" />}
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={signingUp ? "new-password" : "current-password"}
          minLength={signingUp ? 8 : undefined}
        />
        {error && <FormMessage>{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          {signingUp ? "Create Account" : "Sign in"}
        </Button>
      </form>
      <Button
        variant="outline"
        onClick={() => setMode(signingUp ? "sign-in" : "sign-up")}
      >
        {signingUp ? "I already have an Account" : "Create a new Account"}
      </Button>
      <ExistingAccountSignIn
        token={token}
        onSignedIn={onSignedIn}
        disabled={pending}
      />
    </AuthPage>
  )
}

/** Sign-in methods for an Account that already exists: Google, or an Admin passkey. */
function ExistingAccountSignIn({
  token,
  onSignedIn,
  disabled,
}: {
  token: string
  onSignedIn: () => Promise<void>
  disabled: boolean
}) {
  const { error: googleError } = Route.useSearch()
  const passkey = usePasskeySignIn(adminAuthClient, onSignedIn)
  return (
    <>
      {/* Google signs in to an existing Account only; it never creates one. */}
      {googleError && (
        <FormMessage>
          {googleError === "signup_disabled"
            ? "No Account uses that Google email yet. Create one with a password."
            : googleErrorMessage(googleError)}
        </FormMessage>
      )}
      <GoogleButton
        callbackURL={`/invitations/${token}`}
        errorCallbackURL={`/invitations/${token}`}
      />
      {passkey.error && <FormMessage>{passkey.error}</FormMessage>}
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => void passkey.signIn(false)}
      >
        Sign in with a passkey
      </Button>
    </>
  )
}

function WrongAccount({
  email,
  onSignedOut,
}: {
  email: string
  onSignedOut: () => Promise<void>
}) {
  async function signOut() {
    await adminAuthClient.signOut()
    await onSignedOut()
  }
  return (
    <AuthPage title="Wrong Account">
      <p>
        You're signed in with a different email. This Staff invitation is for{" "}
        <strong>{email}</strong>.
      </p>
      <Button onClick={() => void signOut()}>Sign out</Button>
    </AuthPage>
  )
}

function Accept({ token, role }: { token: string; role: string }) {
  const router = useRouter()
  const { error, pending, run } = useAuthAction()

  async function accept() {
    const result = await run(() =>
      adminAuthClient.staff.invitations.accept({ token })
    )
    if (!result.error) await router.navigate({ to: "/" })
  }

  return (
    <AuthPage title="Accept the invitation">
      <p>
        Join Kairo Admin as <strong className="capitalize">{role}</strong>.
      </p>
      {error && <FormMessage>{error}</FormMessage>}
      <Button disabled={pending} onClick={() => void accept()}>
        Accept and join
      </Button>
    </AuthPage>
  )
}
