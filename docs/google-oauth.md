# Google OAuth credentials

"Sign in with Google" on the Storefront needs a Google OAuth **Web application** client. The Storefront Worker reads it from two secrets:

| Variable | What it is |
| --- | --- |
| `GOOGLE_CLIENT_ID` | The client ID, ending in `.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | The client secret |

Without real values the rest of the Storefront works. Only the Google buttons fail (Google shows an `invalid_client` error).

## Create the client

1. Open the [Google Cloud console](https://console.cloud.google.com/) and pick or create a project for Kairo.
2. **Google Auth Platform → Branding** (the OAuth consent screen): set the app name, a support email and the developer contact. Under **Audience**, choose **External**. While the app is in *Testing*, only the test users you list can sign in; publish it to let any Google account sign in. The default scopes (`openid`, `email`, `profile`) need no Google verification.
3. **Google Auth Platform → Clients → Create client**, type **Web application**.
4. **Authorized JavaScript origins**: each Storefront origin, for example `http://localhost:3000` and `https://shop.example.com`.
5. **Authorized redirect URIs**: `<origin>/api/auth/callback/google` for each origin, for example:
   - `http://localhost:3000/api/auth/callback/google`
   - `https://shop.example.com/api/auth/callback/google`

   The origin must match the app's `BETTER_AUTH_URL` exactly (scheme, host and port), or Google rejects the redirect with `redirect_uri_mismatch`.
6. Save, then copy the client ID and secret.

You can use one client for local development and production, or a separate client per environment.

## Set the secrets

Locally, put them in `apps/storefront/.dev.vars` (git-ignored; see `.dev.vars.example`):

```bash
GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
```

In production, set them as Worker secrets:

```bash
cd apps/storefront
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

## How Kairo uses Google

- A new Shopper who signs in with Google gets a Customer Account. Its email counts as verified, taken from Google's `email_verified` claim.
- A Google sign-in whose email matches an existing Account joins that Account instead of creating a second one, but only when both emails are verified: Google's, and the Account's own. If the Account's email is not verified yet, the Shopper is sent back to the sign-in page and asked to verify it first. This blocks someone from signing up with another person's email and keeping a password on that person's Account.
- A signed-in Customer can link Google from the account page. The Google account must use the same, verified email.
- Google is not a Better Auth `trustedProviders` entry on purpose: trusting it would let a Google account with an unverified email join an existing Account.
- Tests never call Google. `packages/auth/test/storefront-google.test.ts` stubs Google's token endpoint and drives the real OAuth callback.
