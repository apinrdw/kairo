# One Account across both apps, with a separate session per app

A person has one Account that works on both the Storefront and the Admin. Admin access comes from a Staff role (Owner, Manager or Support) on that Account, not from a separate staff identity. Each app still issues its own session: signing in to the Storefront never signs you in to the Admin, the Admin session cookie is never set on the Storefront origin, and the Admin rejects any session the Storefront created. We chose one Account so that Staff members who also shop don't juggle two identities, and so that inviting an existing Customer as Staff is just granting a role. The per-app session keeps the security boundary from ADR 0001: a stolen Storefront session is not an Admin session.

## Considered Options

- **Separate identity pools (two user tables)**: the strongest boundary, but every Staff member who shops needs two accounts, and invitations can't reuse an existing Customer Account.
- **One Account with a shared cross-subdomain cookie (SSO)**: smoother, but the Admin would trust a cookie that the customer-facing origin can read and send.

## Consequences

- A Customer Account is one role grant away from Admin access, so Admin sign-in demands a second factor (TOTP) or a passkey, and Staff roles change only through Owner-sent Staff invitations, the first-run setup wizard, or an Owner in the Admin.
- In local development both apps run on `localhost`, where cookies are shared across ports, so the two apps must use different session cookie names.
