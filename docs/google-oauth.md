# Google OAuth credentials

"Sign in with Google" on the Storefront and the Admin needs a Google OAuth **Web application** client. One client can serve both apps. Each app's Worker reads it from two secrets:

| Variable | What it is |
| --- | --- |
| `GOOGLE_CLIENT_ID` | The client ID, ending in `.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | The client secret |

Without real values the rest of each app works. Only the Google buttons fail (Google shows an `invalid_client` error).

## Create the client

1. Open the [Google Cloud console](https://console.cloud.google.com/) and pick or create a project for Kairo.
2. **Google Auth Platform → Branding** (the OAuth consent screen): set the app name, a support email and the developer contact. Under **Audience**, choose **External**. While the app is in *Testing*, only the test users you list can sign in; publish it to let any Google account sign in. The default scopes (`openid`, `email`, `profile`) need no Google verification.
3. **Google Auth Platform → Clients → Create client**, type **Web application**.
4. **Authorized JavaScript origins**: each Storefront and Admin origin, for example `http://localhost:3000`, `http://localhost:3001`, `https://shop.example.com` and `https://admin.example.com`.
5. **Authorized redirect URIs**: `<origin>/api/auth/callback/google` for each origin, for example:
   - `http://localhost:3000/api/auth/callback/google` (Storefront)
   - `http://localhost:3001/api/auth/callback/google` (Admin)
   - `https://shop.example.com/api/auth/callback/google`
   - `https://admin.example.com/api/auth/callback/google`

   The origin must match the app's `BETTER_AUTH_URL` exactly (scheme, host and port), or Google rejects the redirect with `redirect_uri_mismatch`.
6. Save, then copy the client ID and secret.

You can use one client for local development and production, or a separate client per environment.

## Set the secrets

Locally, put them in `apps/storefront/.dev.vars` and `apps/backend/.dev.vars` (git-ignored; see each `.dev.vars.example`):

```bash
GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
```

In production, set them as Worker secrets:

```bash
cd apps/storefront   # then again in apps/backend
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

## How Kairo uses Google

- A new Shopper who signs in with Google gets a Customer Account. Its email counts as verified, taken from Google's `email_verified` claim.
- A Google sign-in whose email matches an existing Account joins that Account instead of creating a second one, but only when both emails are verified: Google's, and the Account's own. If the Account's email is not verified yet, the Shopper is sent back to the sign-in page and asked to verify it first. This blocks someone from signing up with another person's email and keeping a password on that person's Account.
- A signed-in Customer can link Google from the account page. The Google account must use the same, verified email.
- Google is not a Better Auth `trustedProviders` entry on purpose: trusting it would let a Google account with an unverified email join an existing Account.
- Tests never call Google. `packages/auth/test/storefront-google.test.ts` stubs Google's token endpoint and drives the real OAuth callback.

## Google on the Admin

- Google never creates an Admin Account (`disableSignUp`). Staff join through the setup wizard or an invitation; a Google email nobody has goes back to `/sign-in?error=signup_disabled`. The same account-joining rule as the Storefront applies.
- Better Auth's two-factor plugin only asks for a code after a password sign-in. On a Google sign-in it does nothing, so the Admin adds `socialSecondFactor()` (`packages/auth/src/social-second-factor.ts`). For an Account with TOTP, it runs the two-factor plugin's own challenge: the Google session is deleted, a short-lived two-factor cookie is set, and the browser goes to `/sign-in?step=totp`. Only a valid code creates the Admin session.
- An Account without TOTP gets a session that stays `mfaPending`. The Staff check rejects it, so it can only be used to enroll TOTP.
- Tests: `packages/auth/test/admin-google.test.ts`.
