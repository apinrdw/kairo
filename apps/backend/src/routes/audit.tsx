import { Link, createFileRoute } from "@tanstack/react-router"
import type { AuditAction, AuditEvent } from "@workspace/auth/staff"
import { getAuditLog } from "@/server/audit"

export const Route = createFileRoute("/audit")({
  validateSearch: (search: Record<string, unknown>): { before?: string } =>
    typeof search.before === "string" ? { before: search.before } : {},
  loaderDeps: ({ search }) => ({ before: search.before }),
  // The server function runs the Owner-only check; Managers and Support get the error page.
  loader: ({ deps }) => getAuditLog({ data: deps }),
  component: AuditLog,
  errorComponent: NoAuditAccess,
})

/** A label per recorded action. Rows written by other code show as written. */
const ACTION_LABELS: Record<AuditAction, string> = {
  "setup.completed": "Completed setup",
  "invitation.sent": "Sent a Staff invitation",
  "invitation.accepted": "Accepted a Staff invitation",
  "invitation.revoked": "Revoked a Staff invitation",
  "role.changed": "Changed a Staff role",
  "staff.removed": "Removed a Staff member",
  "factors.reset": "Reset sign-in factors",
}

const actionLabel = (action: string) =>
  Object.hasOwn(ACTION_LABELS, action)
    ? ACTION_LABELS[action as AuditAction]
    : action

function actorLabel(actor: AuditEvent["actor"]) {
  if (!actor) return "Setup wizard"
  if (actor.name === null) return "Removed Account"
  return actor.name
}

function Person({
  name,
  email,
}: {
  name: string | null
  email: string | null
}) {
  if (!name && !email) return <span className="text-muted-foreground">–</span>
  return (
    <span className="flex flex-col">
      {name && <span>{name}</span>}
      {email && <span className="text-xs text-muted-foreground">{email}</span>}
    </span>
  )
}

function AuditLog() {
  const { events, older } = Route.useLoaderData()
  const { before } = Route.useSearch()

  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col gap-6 p-6">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-medium">Audit log</h1>
        <Link to="/" className="text-sm underline">
          Admin home
        </Link>
      </header>
      {events.length === 0 ? (
        <p>No Staff access changes yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-muted-foreground">
              <tr>
                <th className="py-2 pr-4 font-medium">When</th>
                <th className="py-2 pr-4 font-medium">Who</th>
                <th className="py-2 pr-4 font-medium">Action</th>
                <th className="py-2 font-medium">Affected</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-b align-top">
                  <td className="py-2 pr-4 whitespace-nowrap">
                    <time
                      dateTime={event.createdAt.toISOString()}
                      suppressHydrationWarning
                    >
                      {event.createdAt.toLocaleString()}
                    </time>
                  </td>
                  <td className="py-2 pr-4">
                    <Person
                      name={actorLabel(event.actor)}
                      email={event.actor?.email ?? null}
                    />
                  </td>
                  <td className="py-2 pr-4">{actionLabel(event.action)}</td>
                  <td className="py-2">
                    <Person
                      name={event.subject?.name ?? null}
                      email={event.subject?.email ?? null}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav className="flex gap-4 text-sm">
        {before && (
          <Link to="/audit" search={{}} className="underline">
            Newest events
          </Link>
        )}
        {older && (
          <Link to="/audit" search={{ before: older }} className="underline">
            Older events
          </Link>
        )}
      </nav>
    </main>
  )
}

function NoAuditAccess() {
  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-medium">Audit log</h1>
      <p>Only Owners can see the audit log.</p>
      <Link to="/" className="text-sm underline">
        Admin home
      </Link>
    </main>
  )
}
