import { adminAuthClient } from "@workspace/auth/client/admin"
import { STAFF_ROLES, isStaffRole } from "@workspace/auth/access"
import type { StaffMember, StaffRole } from "@workspace/auth/staff"
import { Button } from "@workspace/ui/components/button"
import { FormMessage } from "@workspace/ui/components/auth-form"
import { useAuthAction } from "./use-auth-action"

const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Owner",
  manager: "Manager",
  support: "Support",
}

/** One `<option>` per Staff role, for role pickers. */
export function StaffRoleOptions() {
  return STAFF_ROLES.map((role) => (
    <option key={role} value={role}>
      {ROLE_LABELS[role]}
    </option>
  ))
}

function factorsLabel(member: StaffMember) {
  const factors = [
    member.totp && "TOTP",
    member.passkeys > 0 &&
      `${member.passkeys} passkey${member.passkeys === 1 ? "" : "s"}`,
  ].filter(Boolean)
  return factors.length > 0 ? factors.join(", ") : "None"
}

const lastSignInLabel = (member: StaffMember) =>
  member.lastSignInAt
    ? `last signed in ${member.lastSignInAt.toLocaleString()}`
    : "never signed in"

/**
 * The Staff members list: role, factors, last sign-in, and for each one a role picker,
 * Reset factors (not for yourself) and Remove. The server refuses the last Owner and stale sessions; errors show here.
 */
export function StaffMembers({
  members,
  viewerId,
  onChanged,
  onStaleSession,
}: {
  members: Array<StaffMember>
  viewerId: string
  onChanged: () => Promise<void>
  onStaleSession: (stale: boolean) => void
}) {
  const action = useAuthAction()

  async function change(run: () => ReturnType<typeof action.run>) {
    const result = await run()
    onStaleSession(result.error?.code === "STALE_SESSION")
    if (!result.error) await onChanged()
  }

  const changeRole = (member: StaffMember, role: StaffRole) =>
    change(() =>
      action.run(() =>
        adminAuthClient.staff.members.changeRole({ userId: member.id, role })
      )
    )

  function remove(member: StaffMember) {
    const ok = window.confirm(
      `Remove ${member.name} from Staff? Their Admin sessions end now. They keep their Account as a Customer.`
    )
    if (!ok) return
    void change(() =>
      action.run(() =>
        adminAuthClient.staff.members.remove({ userId: member.id })
      )
    )
  }

  function resetFactors(member: StaffMember) {
    const ok = window.confirm(
      `Reset ${member.name}'s second factors? Their TOTP, backup codes and Admin passkeys are deleted and their Admin sessions end. They enroll again at their next sign-in.`
    )
    if (!ok) return
    void change(() =>
      action.run(() =>
        adminAuthClient.staff.members.resetFactors({ userId: member.id })
      )
    )
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">Staff members</h2>
      <p className="text-sm">
        Changing a role, resetting factors or removing someone needs a sign-in
        from the last 10 minutes. There must always be at least one Owner.
      </p>
      {action.error && <FormMessage>{action.error}</FormMessage>}
      <ul className="flex flex-col divide-y text-sm">
        {members.map((member) => (
          <li
            key={member.id}
            className="flex flex-wrap items-center justify-between gap-4 py-2"
          >
            <span className="flex flex-col">
              <span>
                {member.name}
                {member.id === viewerId && " (you)"}{" "}
                <span className="text-muted-foreground">{member.email}</span>
              </span>
              <span className="text-muted-foreground">
                Factors: {factorsLabel(member)}, {lastSignInLabel(member)}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <select
                aria-label={`Staff role of ${member.name}`}
                value={member.role}
                disabled={action.pending}
                onChange={(event) => {
                  const role = event.target.value
                  if (isStaffRole(role)) void changeRole(member, role)
                }}
                className="h-9 rounded-md border bg-transparent px-2"
              >
                <StaffRoleOptions />
              </select>
              {member.id !== viewerId && (
                <Button
                  variant="outline"
                  disabled={action.pending}
                  onClick={() => resetFactors(member)}
                >
                  Reset factors
                </Button>
              )}
              <Button
                variant="outline"
                disabled={action.pending}
                onClick={() => remove(member)}
              >
                Remove
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
