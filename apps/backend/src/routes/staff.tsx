import { useState } from "react"
import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import { Field, FormMessage } from "@workspace/ui/components/auth-form"
import { StaffMembers } from "@/components/staff-members"
import { useAuthAction } from "@/components/use-auth-action"
import { getStaffPage } from "@/server/staff-page"

export const Route = createFileRoute("/staff")({
  loader: () => getStaffPage(),
  errorComponent: () => (
    <main className="mx-auto max-w-2xl p-6">
      <p>Only Owners can manage Staff.</p>
    </main>
  ),
  component: Staff,
})

/** Owners manage Staff members, invite Staff and revoke pending invitations. */
function Staff() {
  const { members, invitations, viewerId } = Route.useLoaderData()
  const router = useRouter()
  const [memberStale, setMemberStale] = useState(false)
  const invite = useAuthAction()
  const revoke = useAuthAction()

  async function onInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const result = await invite.run(() =>
      adminAuthClient.staff.invitations.send({
        email: String(form.get("email")),
        role: String(form.get("role")) as "owner" | "manager" | "support",
      })
    )
    if (!result.error) {
      formElement.reset()
      await router.invalidate()
    }
  }

  async function onRevoke(id: string) {
    const result = await revoke.run(() =>
      adminAuthClient.staff.invitations.revoke({ id })
    )
    if (!result.error) await router.invalidate()
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col gap-6 p-6">
      <nav className="text-sm">
        <Link to="/" className="underline">
          Kairo Admin
        </Link>
      </nav>
      <h1 className="text-2xl font-medium">Staff</h1>

      <StaffMembers
        members={members}
        viewerId={viewerId}
        onChanged={() => router.invalidate()}
        onStaleSession={setMemberStale}
      />

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Invite someone</h2>
        <p className="text-sm">
          They get an email with a link that works for 7 days. Inviting and
          revoking need a sign-in from the last 10 minutes.
        </p>
        <form className="flex flex-col gap-4" onSubmit={onInvite}>
          <Field label="Email" name="email" type="email" autoComplete="off" />
          <label className="flex flex-col gap-1 text-sm">
            Role
            <select
              name="role"
              defaultValue="support"
              className="h-9 rounded-md border bg-transparent px-2"
            >
              <option value="support">Support</option>
              <option value="manager">Manager</option>
              <option value="owner">Owner</option>
            </select>
          </label>
          {invite.error && <FormMessage>{invite.error}</FormMessage>}
          <Button type="submit" disabled={invite.pending}>
            Send invitation
          </Button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Pending invitations</h2>
        {revoke.error && <FormMessage>{revoke.error}</FormMessage>}
        {invitations.length === 0 ? (
          <p className="text-sm">No pending invitations.</p>
        ) : (
          <ul className="flex flex-col divide-y text-sm">
            {invitations.map((invitation) => (
              <li
                key={invitation.id}
                className="flex items-center justify-between gap-4 py-2"
              >
                <span>
                  {invitation.email}{" "}
                  <span className="text-muted-foreground capitalize">
                    {invitation.role}, expires{" "}
                    {invitation.expiresAt.toLocaleDateString()}
                  </span>
                </span>
                <Button
                  variant="outline"
                  disabled={revoke.pending}
                  onClick={() => void onRevoke(invitation.id)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {(memberStale || (invite.code ?? revoke.code) === "STALE_SESSION") && (
        <p className="text-sm">
          <Link to="/sign-in" className="underline">
            Sign in again
          </Link>{" "}
          to continue.
        </p>
      )}
    </main>
  )
}
