import { acceptAssessment } from './assessmentHttp';
import {
  httpRouter,
  httpActionGeneric,
  makeFunctionReference,
} from "convex/server";
const router = httpRouter();
const ref = (name) => makeFunctionReference("store:" + name);
const random = () => crypto.randomUUID().replaceAll("-", "");
const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
const shortCode = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (b) => alphabet[b & 31],
  ).join("");
const hash = async (str) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
const cookie = (name, value, age) =>
  "__Host-nook-" +
  name +
  "=" +
  value +
  "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
  age;
function read(req, name) {
  return (
    req.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((x) => x.startsWith("__Host-nook-" + name + "="))
      ?.split("=")[1] || ""
  );
}
function response(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
function redirect(path) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: path,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
const handler = httpActionGeneric(async (ctx, req) => {
  const internal = new URL(req.url).pathname.startsWith("/api/internal/");
  const origin = internal ? "https://internal.nookinfra.com" : process.env.PORTAL_ORIGIN,
    client = process.env.WORKOS_CLIENT_ID,
    secret = process.env.WORKOS_API_KEY;
  if (!process.env.PORTAL_ORIGIN || !origin)
    return response({ error: "Portal setup is pending." }, 503);
  const url = new URL(req.url),
    op = url.pathname.split("/").pop();
  if ((op === "google" || op === "callback") && (!client || !secret))
    return redirect(origin + "/login?error=google&reason=provider");
  const prior = await hash(read(req, "session"));
  if (!internal && op==="assessment" && req.method==="POST") {
    if(req.headers.get("origin")!==origin) return response({error:"Invalid request"},403);
    return acceptAssessment(ctx,req,prior);
  }
  if(internal && op==="assessmentDownload" && req.method==="GET"){
    try {
      const input={id:url.searchParams.get("id"),index:url.searchParams.get("index")};
      const file=await ctx.runMutation(ref("portal"),{op:"assessmentFile",input,digest:prior,internal:true});
      const blob=await ctx.storage.get(file.blob);
      if(!blob) return response({error:"File unavailable"},404);
      return new Response(blob,{headers:{"Content-Type":"application/octet-stream","X-Content-Type-Options":"nosniff",
        "Cache-Control":"private, no-store","Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(file.name)}});
    } catch { return response({error:"Founder access required"},403); }
  }
  if (
    req.method === "POST" &&
    (req.headers.get("origin") !== origin ||
      !req.headers.get("content-type")?.startsWith("application/json"))
  )
    return response({ error: "Invalid request" }, 403);
  if (req.method === "GET" && op === "google") {
    const flow = internal ? "founder" : url.searchParams.get("intent") === "link" ? "link" : "signin";
    const state = flow + "." + random(),
      auth = new URL("https://api.workos.com/user_management/authorize");
    auth.search = new URLSearchParams({
      client_id: client,
      provider: "GoogleOAuth",
      redirect_uri: process.env.PORTAL_ORIGIN + "/api/portal/callback",
      response_type: "code",
      state,
    });
    const result = redirect(auth.href);
    result.headers.append("Set-Cookie", cookie("state", state, 600));
    return result;
  }
  if (req.method === "GET" && op === "callback") {
    // WorkOS returns to the registered portal callback. Only the internal host
    // has the founder flow’s host-only state cookie and may finish this exchange.
    const incoming = url.searchParams.get("state") || "";
    if (!internal && /^founder\.[a-f0-9]{32}$/.test(incoming)) {
      const dest = new URL("https://internal.nookinfra.com/api/internal/callback");
      dest.searchParams.set("state", incoming);
      dest.searchParams.set("code", url.searchParams.get("code") || "");
      if (url.searchParams.get("error") === "access_denied") dest.searchParams.set("error", "access_denied");
      return redirect(dest.href);
    }
    const state = read(req, "state");
    function fail(reason) {
      console.warn("Nook Google sign-in", {portal: internal ? "founder" : "customer", reason});
      return redirect(origin + "/login?error=google&reason=" + reason);
    }
    if (!state || internal !== state.startsWith("founder.") || state !== incoming)
      return fail("expired");
    if (!url.searchParams.get("code"))
      return fail(url.searchParams.get("error") === "access_denied" ? "cancelled" : "incomplete");
    let stage = "provider";
    try {
      const exchange = await fetch(
        "https://api.workos.com/user_management/authenticate",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: client,
            client_secret: secret,
            grant_type: "authorization_code",
            code: url.searchParams.get("code"),
          }),
        },
      );
      if (!exchange.ok) return fail("provider");
      const { user } = await exchange.json();
      if (user?.email_verified !== true || !user.email || !user.id) return fail("unverified");
      stage = "service";
      const token = random();
      await ctx.runMutation(ref(internal ? "founderLogin" : "google"), {
        email: user.email,
        name: [user.first_name, user.last_name].filter(Boolean).join(" "),
        subject: user.id,
        ...(internal ? {} : { prior }),
        ...(!internal && state.startsWith("signin.") ? {intent:"signin"} : {}),
        ...(!internal && state.startsWith("link.") ? {intent:"link"} : {}),
        fresh: await hash(token),
      });
      const result = redirect(origin + "/portal");
      result.headers.append("Set-Cookie", cookie("session", token, 604800));
      result.headers.append("Set-Cookie", cookie("state", "", 0));
      return result;
    } catch (err) {
      const known = ["account_unavailable", "invite_expired", "invited_account"];
      return fail(known.includes(err?.data) ? err.data : stage);
    }
  }
  if (req.method !== "POST") return response({ error: "Unknown route" }, 404);
  try {
    const body = await req.text();
    if (body.length > 8192)
      return response({ error: "Request too large" }, 413);
    const input = JSON.parse(body);
    if (op === "adminCode" || (internal && op === "code")) return response({ error: "Google sign-in required" }, 403);
    if (op === "code") {
      const token = random();
      const value = String(input.code).replace(/[\s-]/g, "").toLowerCase();
      const args = { code: await hash(value), fresh: await hash(token) };
      const legacy = /^[0-9a-f]{32}$/.test(value);
      if (legacy) await ctx.runMutation(ref("redeem"), args);
      else if (
        value.length !== 12 ||
        !(await ctx.runMutation(ref("loginCode"), args))
      )
        return response(
          { error: "Code unavailable. Check the code or try again later." },
          403,
        );
      const result = response({ ok: true });
      result.headers.append(
        "Set-Cookie",
        cookie("session", token, legacy ? 1800 : 604800),
      );
      result.headers.append("Set-Cookie", cookie("state", "", 0));
      return result;
    }
    const code = ["invite", "issueCode", "createNamed"].includes(op)
      ? shortCode()
      : null;
    if (code) input.codeDigest = await hash(code);
    const data = await ctx.runMutation(ref("portal"), {
      op,
      input,
      digest: prior,
      internal,
    });
    const result = response(
      code ? { code: code.match(/.{1,4}/g).join("-") } : data,
    );
    if (op === "logout") {
      result.headers.append("Set-Cookie", cookie("session", "", 0));
      result.headers.append("Set-Cookie", cookie("state", "", 0));
    }
    return result;
  } catch (err) {
    if (op === "me") {
      if (err?.data === "signed_out") return response({error:"Sign in required."}, 401);
      return response({error:"Nook could not load your account. Please retry."}, 503);
    }
    return response(
      {
        error:
          op === "code"
            ? "This code is invalid, expired or already used."
            : "Access unavailable. Check your sign-in and permissions.",
      },
      403,
    );
  }
});
for (const method of ["GET", "POST"])
  for (const pathPrefix of ["/api/portal/", "/api/internal/"]) router.route({ pathPrefix, method, handler });
export default router;
