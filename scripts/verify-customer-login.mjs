// Verify the same public entry point customers use, without a customer credential.
import assert from "node:assert/strict";

const portal = "https://app.nookinfra.com";
const get = url => fetch(url, {redirect:"manual", signal:AbortSignal.timeout(15000)});
const publicLogin = await get("https://nookinfra.com/login");
assert.equal(publicLogin.headers.get("location"), portal + "/login");
const start = await get(portal + "/api/portal/google");
assert.equal(start.status, 303);
const target = new URL(start.headers.get("location"));
assert.equal(target.origin + target.pathname, "https://api.workos.com/user_management/authorize");
assert.equal(target.searchParams.get("provider"), "GoogleOAuth");
assert.equal(target.searchParams.get("redirect_uri"), portal + "/api/portal/callback");
const state = target.searchParams.get("state");
assert.ok(/^signin\.[0-9a-f]{32}$/.test(state), "Customer sign-in flow must be active");
assert.ok(start.headers.getSetCookie().some(c => c.startsWith("__Host-nook-state=" + state + ";")), "Missing sign-in state cookie");
const guest = await fetch(portal + "/api/portal/me", {
  method:"POST", headers:{Origin:portal,"Content-Type":"application/json"}, body:"{}", signal:AbortSignal.timeout(15000),
});
assert.equal(guest.status, 401);
