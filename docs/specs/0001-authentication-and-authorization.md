# Spec 0001: Authentication and authorization with Better Auth

Status: agreed design, not built yet
Branch: `feat/better-auth-access`
Terms: [`GLOSSARY.md`](../../GLOSSARY.md). Decisions: [ADR 0001](../adr/0001-admin-as-separate-app.md), [0002](../adr/0002-cf-cli-and-vite-plugin-v2.md), [0004](../adr/0004-cloudflare-d1-as-database.md), [0005](../adr/0005-infisical-secrets-injected-at-deploy.md), [0006](../adr/0006-one-account-per-app-sessions.md), [0007](../adr/0007-better-auth-mounted-per-app.md).

## Goal

Customers can sign in on the Storefront, and Guests can still check out. Staff members sign in to the Admin with a second factor and get only what their Staff role allows. One Account works in both apps, but each app has its own session.

## Out of scope (deferred)

- Disabling Customer Accounts
- Customers deleting their own Account
- Staff impersonating Customers
- 2FA for Customers
- Attaching guest orders to an Account. The rule is already agreed (attach when the email is verified), but it is built once Orders exist.

## Architecture

### Packages

| Package                | Contents                                                                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/catalog`     | The D1 database's one Drizzle schema and migration chain (ADR 0004). The Better Auth and Staff tables live in `src/auth/schema.ts`, and `@workspace/catalog/auth` hands them to `packages/auth`. (Originally planned as a separate `packages/db`.) |
| `packages/auth` (new)  | Shared Better Auth options, the access-control statement and roles, and two factories: `createStorefrontAuth(env)` and `createAdminAuth(env)`. Also matching client helpers for each app.                                                          |
| `packages/email` (new) | `sendEmail` on top of the Cloudflare Email Service binding, plus templates for verification, password reset and Staff invitation emails.                                                                                                           |

Both apps deploy as Cloudflare Workers, using the Cloudflare Vite plugin v2 and a `cloudflare.config.ts` for each app (ADR 0002), which sets the D1 binding, the `send_email` binding and `BETTER_AUTH_URL` per mode. Both bind the **same** D1 database and the same `BETTER_AUTH_SECRET`. D1 bindings exist only per request, so each request builds its auth instance from `env`. That instance can be cached per isolate, keyed by the binding.

Each app mounts its handler as a TanStack Start server route at `/api/auth/$`. Server functions and route `beforeLoad` read the session through the app's own instance. Use Better Auth's TanStack Start cookie plugin.

### Database schema

The Drizzle schema is the **union** of the tables and columns that both instances' plugins need, so each instance can read every row:

- Core: `user`, `session`, `account`, `verification`
- `twoFactor` (TOTP secret, backup codes) and `user.twoFactorEnabled`
- `passkey`
- `user.role`: `null` means a Customer only; otherwise `owner`, `manager` or `support`. Use the Better Auth admin plugin's role field or an `additionalFields` column. Pick one in slice 1.
- `session.app`: `'storefront' | 'admin'`, set in a `databaseHooks.session.create.before` hook by each instance
- `staff_invitation`: id, email, role, invitedBy, tokenHash, expiresAt, acceptedAt, acceptedBy, revokedAt, revokedBy, createdAt
- `staff_audit_event`: id, actorUserId (null for the setup wizard), action, subjectUserId, subjectEmail, details (JSON), createdAt. Append-only.
- `setup_state`, or a check for "any user with role `owner`": decides whether the setup wizard is open

Migrations: drizzle-kit generates SQL into `packages/catalog/migrations`, and `wrangler d1 migrations apply` applies it. Use the Better Auth CLI only to check that the schema has every field it needs.

### Instance differences

| Setting           | Storefront                                        | Admin                                                                                      |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Cookie prefix     | `kairo-shop`                                      | `kairo-admin` (separate names are required, because localhost shares cookies across ports) |
| Session lifetime  | 30 days, rolling (`updateAge` about 1 day)        | 12 hours, absolute (no rolling)                                                            |
| Fresh-session age | default                                           | 10 minutes, for sensitive actions                                                          |
| Sign-up           | email + password, Google                          | **off** (the setup wizard and invitations go through custom endpoints)                     |
| Sign-in           | email + password (verified only), Google, passkey | email + password or Google, then TOTP; or passkey alone                                    |
| Plugins           | passkey                                           | passkey, twoFactor (TOTP + backup codes), admin (access control), custom `staff` plugin    |
| `trustedOrigins`  | Storefront origin                                 | Admin origin                                                                               |

The Storefront instance does **not** load the twoFactor plugin. A Staff member with TOTP turned on can still sign in to the Storefront with just their password. That is intended, because the second factor protects the Admin only.

## Authorization model

### Staff roles and permissions

Defined once in `packages/auth` with Better Auth's `createAccessControl`:

| Resource → action                                           | Owner | Manager | Support |
| ----------------------------------------------------------- | :---: | :-----: | :-----: |
| catalog: read / write                                       | ✓ / ✓ |  ✓ / ✓  |  ✓ / –  |
| order: read / write                                         | ✓ / ✓ |  ✓ / ✓  |  ✓ / –  |
| stock: read / write                                         | ✓ / ✓ |  ✓ / ✓  |  – / –  |
| customer: read                                              |   ✓   |    ✓    |    ✓    |
| staff: read / invite / change-role / remove / reset-factors | ✓ all |    –    |    –    |
| audit: read                                                 |   ✓   |    –    |    –    |

New resources are added here as Admin features land. Support never gets a write action, and refunds are not a Support action.

### Enforcement

1. **Admin session gate.** This lives in one helper, `requireStaff(permission?)`, used by every Admin server function and the root `beforeLoad`. It rejects the request when:
   - there is no session,
   - `session.app !== 'admin'`,
   - `user.role` is null,
   - second-factor rules aren't met (see below), or
   - the permission check fails (`auth.api.userHasPermission`).
2. **Admin root route.** Signed-out users are redirected to `/sign-in`. A signed-in Account with no Staff role sees a "no Admin access" page and is signed out of the Admin. The UI only hides controls; the server-function check is what actually enforces access.
3. **Fresh session.** Sensitive actions (invite, change role, remove, reset factors, revoke invitation) also need a session that is less than 10 minutes old. Otherwise the server asks the Staff member to sign in again.
4. **Storefront.** Account pages need a Storefront session. Checkout never needs one.

### Second-factor rule for the Admin

An Admin session is valid only if it was created by **passkey sign-in**, or by password or Google sign-in **followed by a verified TOTP code**.

- The twoFactor plugin holds back the session after a password sign-in until the TOTP is verified.
- **Verify in slice 4:** check whether the twoFactor plugin also steps in after a Google OAuth callback. If it doesn't, the Admin instance marks Google-created sessions `mfaPending` (a session field) and `requireStaff` rejects them until `/two-factor/verify-totp` clears the flag.
- A Staff member with neither TOTP nor a passkey enrolled can't get a valid Admin session. Enrollment happens while accepting an invitation, or in the setup wizard.

## Flows

### Storefront

- **Sign up:** email + password. The Account is created unverified and a verification email is sent. Sign-in is blocked until the email is verified (`requireEmailVerification`). Google sign-up counts as verified.
- **Sign in:** email + password, Google, or a passkey (conditional UI / autofill).
- **Password reset:** request by email, then follow the reset link. Resetting the password revokes the Account's other sessions.
- **Account page:** add or remove passkeys, link Google, change password, sign out.
- **Account linking:** Google and email + password Accounts with the same verified email are linked (Better Auth `accountLinking`, with Google as a trusted provider).

### Admin setup wizard (first run)

1. A visit to any Admin route while no Owner exists redirects to `/setup`. Once an Owner exists, `/setup` returns 404.
2. The form asks for the `ADMIN_SETUP_TOKEN` (a Worker secret, compared in constant time), then the Owner's email, name and password. If an Account with that email already exists, the person signs in to it instead.
3. The email is verified, then TOTP is enrolled (QR code, confirm a code, show backup codes), or a passkey is enrolled.
4. In one D1 batch: set `role = owner` and write a `setup.completed` audit event. The batch first re-checks that no Owner exists, so two people racing the wizard can't both win.

### Staff invitations

1. **Send.** An Owner with a fresh session enters an email and a role. This writes a `staff_invitation` row (7-day expiry, random token stored as a hash), emails a link to `/invitations/<token>`, and writes an `invitation.sent` audit event. Inviting the same email again revokes the earlier pending invitation.
2. **Accept.** The invitee opens the link. They sign in, or sign up there (custom endpoint: the Admin has no public sign-up, but an invitation allows it for that email). The Account's **verified** email must match the invitation's email.
3. **Enroll.** If the Account has neither TOTP nor a passkey, the invitee enrolls one now. Backup codes are shown to every Staff role, not only Owners.
4. **Activate.** In one D1 batch: set `user.role`, mark the invitation accepted, and write an `invitation.accepted` audit event. The token is single-use. Expired or revoked tokens show a clear error page.
5. **Revoke.** Any Owner can revoke a pending invitation (`invitation.revoked` audit event).

### Staff management (Owners only)

- List Staff members (role, factors enrolled, last sign-in) and pending invitations.
- **Change role** (fresh session): blocked if it would leave zero Owners. Writes `role.changed`.
- **Remove** (fresh session): sets `role = null` and revokes all of that person's `app = 'admin'` sessions. Their Account stays a Customer. Blocked if it would leave zero Owners. Writes `staff.removed`.
- **Reset factors** (fresh session): deletes another Staff member's TOTP secret, backup codes and passkeys, and revokes their Admin sessions. On their next Admin sign-in they must enroll again. An Owner can't reset their own factors this way. Writes `factors.reset`.
- **Audit log page:** a list of `staff_audit_event`, newest first.

## Email

`packages/email` sends through the Cloudflare Email Service Workers binding. Templates: email verification, password reset, Staff invitation. In local development, a dev flag logs messages to the console instead of sending them.

**Check in slice 1:** confirm that Cloudflare Email Service can send transactional mail to any recipient for this account (not only to verified Email Routing destinations). If it can't, stop and decide again; don't switch providers quietly.

## Security notes

- Rate limits: Better Auth's built-in limits, with storage in the database (Workers memory doesn't persist between requests). Use tighter custom rules for `/sign-in/*`, `/two-factor/*` and the setup endpoint.
- Every origin is listed in `trustedOrigins`, so Better Auth's CSRF and origin checks stay on.
- Secrets per Worker: `BETTER_AUTH_SECRET` (shared by both apps), `ADMIN_SETUP_TOKEN` (Admin only), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Each app's `BETTER_AUTH_URL` and `EMAIL_FROM` are plain vars in its `cloudflare.config.ts`.
- Passkeys: the RP ID is each app's own hostname, so a passkey made on the Storefront does not work on the Admin. Staff members enroll a separate passkey in the Admin.

## Suggested slices

1. **Foundation:** the D1 schema and migrations (now in `packages/catalog`), `packages/email`, `packages/auth` shared core, Cloudflare Workers config for both apps, `/api/auth/$` mounted in each app, the `session.app` tag.
2. **Storefront auth:** sign up (with verification), sign in, reset password, Google, passkeys, account page.
3. **Admin gate + setup wizard:** `requireStaff`, the access-control roles, the Admin sign-in page, TOTP enrollment and verification, passkey sign-in, `/setup`.
4. **Admin second-factor hardening:** check the Google-plus-TOTP path, fresh-session checks, backup codes.
5. **Staff invitations:** send, accept, enroll, activate, revoke, plus the email template.
6. **Staff management + audit log:** list, change role, remove, reset factors, last-Owner guard, audit log page.

## Acceptance checks

- A Storefront session cookie sent to the Admin is rejected, and so is a session row with `app = 'storefront'`.
- An Account without a Staff role can't call any Admin server function.
- A password sign-in to the Admin without a TOTP code never produces a usable session. The same goes for Google sign-in.
- A Support Staff member gets an authorization error on every write.
- The last Owner can't be demoted or removed.
- An invitation can't be accepted by an Account with a different verified email, after it expires, after it's revoked, or a second time.
- Once an Owner exists, `/setup` returns 404, and a wrong setup token is rejected.
- Every Staff access change writes exactly one audit event.
- Guests can still reach checkout without an Account.
