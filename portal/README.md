# Nook customer portal

Run Node 24 and npm ci inside portal/. Run npm test for the invite and company-access regression test. The site's existing build and test commands run from the repository root.

## Connect a deployment

Sign in to Convex under the Nook owner account. From portal/, run npx convex dev --once and choose the Nook team and project. Accept the managed WorkOS environment when prompted. Configure the production environment when running npx convex deploy. Enable Google OAuth in the associated WorkOS environment and finish its production Google credential setup. The registered callback is https://app.nookinfra.com/api/portal/callback.

Set PORTAL_ORIGIN to https://app.nookinfra.com. Verify that WORKOS_CLIENT_ID and WORKOS_API_KEY exist in that same deployment. Keep credentials in provider settings.

Route app.nookinfra.com to the existing Nook Worker. Set the Worker's PORTAL_ORIGIN to the same origin and CONVEX_SITE_URL to the deployment's HTTPS HTTP-actions URL ending in .convex.site. Build and deploy the Worker with those bindings preserved. The public site and intake stay on the existing hostname.

## First login and reports

Regular users sign in at /login. New Google identities require approval. Approved users can also sign in with their personal codes. Founders sign in with Google on internal.nookinfra.com. The server checks verified email and founder session audience. Public and founder logins use the same registered WorkOS callback. A founder flow returns to the fixed internal origin to validate its host-only state cookie before exchanging the code. The old shared administrator login cannot create or use founder sessions.

Customer Review lists companies, studies, and members. View as uses the customer renderer and read-only data. Manage Users and Activity Log retain access management and founder-attributed audit history. Public site submissions remain available from Customer Review.

Release the Worker and backend with the Release founder console workflow from main using the existing Cloudflare credential and a production Convex deploy key. Verify the individual Google login and shared-code retirement on the deployed domain.
