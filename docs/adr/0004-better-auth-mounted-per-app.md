# Better Auth runs inside each app, not as an auth service

Each app's Worker mounts its own Better Auth handler at `/api/auth/*`, built from a shared `packages/auth` config and pointed at the same D1 database and auth secret. There is no separate auth Worker. Each app's instance differs where the apps differ: the Admin's sessions last 12 hours and require a second factor or passkey, the Storefront's last 30 days, and only the Admin enables Staff invitations and the setup wizard. We chose this because ADR 0001 already avoids a third app, and the shared config keeps both instances agreeing on the Account schema. The cost is that both Workers carry auth code, and a change to the shared config ships to both apps at once.

## Considered Options

- **A dedicated auth Worker reached by service binding**: one place for auth and a cleaner boundary, but a third deployable and an internal API contract we don't need yet.
