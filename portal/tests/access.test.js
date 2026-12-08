import { expect, test } from "vitest";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import schema from "../convex/schema.js";

test("Sky Harbour site requests persist after sign-out and a new sign-in", async () => {
  const db = convexTest(schema, {...import.meta.glob("../convex/*.js"), "../convex/_generated/server.js": () => import("convex/server")});
  const call = (name,args) => db.mutation(makeFunctionReference("store:" + name),args);
  const email = "sample-owner@example.org";
  const google = fresh => call("google",{email,subject:email,name:"Sample owner",intent:"signin",prior:"",fresh});
  const op = (digest,op,input={}) => call("portal",{digest,op,input});
  await db.run(ctx => ctx.db.insert("people",{email,name:"Sample owner",role:"viewer",status:"approved",company:"Sky Harbour sample",epoch:1,logins:0}));
  await google("first");
  const request = {site:"Test site",address:"100 Test Road",notes:"Test intake note",requestId:crypto.randomUUID()};
  expect(await op("first","submit",request)).toBe(true);
  expect(await op("first","submit",request)).toBe(true);
  await op("first","logout");
  await expect(op("first","mine")).rejects.toThrow();
  await google("second");
  const saved = await op("second","mine");
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject(request);
  await expect(op("second","setSiteRequestVisibility",{requestId:crypto.randomUUID(),hidden:true})).rejects.toThrow("Site request unavailable");
  await op("second","setSiteRequestVisibility",{requestId:request.requestId,hidden:true});
  await op("second","logout");
  await google("third");
  expect(await op("third","mine")).toMatchObject([{...request,hiddenFromSites:true}]);
  await op("third","setSiteRequestVisibility",{requestId:request.requestId,hidden:false});
  expect(await op("third","mine")).toMatchObject([{...request,hiddenFromSites:false}]);
});

test("invite, identity link, company access, approval, audit and revocation", async () => {
  const modules = {
    ...import.meta.glob("../convex/*.js"),
    "../convex/_generated/server.js": () => import("convex/server"),
  };
  const db = convexTest(schema, modules);
  const call = (method, args) =>
    db.mutation(makeFunctionReference("store:" + method), args);
  const google = (email, fresh, prior = "") =>
    call("google", { email, subject: email, name: email, fresh, prior });
  const op = (digest, op, input = {}) => call("portal", { digest, op, input, internal:digest==="admin" });
  process.env.NOOK_ADMIN_EMAIL = "owner@example.org";
  const adminDigest = "a".repeat(64);
  expect(await call("loginCode", {code:adminDigest,fresh:"old",adminLogin:true})).toBe(false);
  await expect(call("founderLogin",{email:"visitor@example.org",name:"Harsh",subject:"other",fresh:"bad"})).rejects.toThrow();
  await call("founderLogin",{email:"hvsanghi@gmail.com",name:"Founder",subject:"founder",fresh:"admin"});
  await expect(call("portal",{digest:"admin",op:"dashboard",input:{}})).rejects.toThrow();
  await google("owner@example.org", "owner");
  expect((await op("owner", "me")).admin).toBe(false);
  await op("admin", "approve", {email: "owner@example.org"});
  await google("visitor@example.org", "visitor");
  await expect(op("visitor", "dashboard")).rejects.toThrow();
  await expect(op("visitor", "sites")).rejects.toThrow();
  await op("admin", "invite", {
    email: "pilot@example.org",
    company: "Sky Harbour",
    codeDigest: "invitation",
  });
  await op("admin", "addAlias", {
    email: "pilot@example.org",
    address: "personal@example.org",
  });
  await expect(
    op("admin", "invite", {
      email: "personal@example.org",
      codeDigest: "duplicate",
    }),
  ).rejects.toThrow();
  await expect(
    op("admin", "addAlias", {
      email: "pilot@example.org",
      address: "owner@example.org",
    }),
  ).rejects.toThrow();
  await op("admin", "issueCode", {
    email: "owner@example.org",
    codeDigest: "founder-code",
  });
  expect(
    await call("loginCode", { code: "founder-code", fresh: "founder-stage" }),
  ).toBe(true);
  expect((await op("founder-stage", "me")).admin).toBe(false);
  expect(
    await call("loginCode", { code: "invitation", fresh: "temporary" }),
  ).toBe(true);
  expect(await call("loginCode", { code: "invitation", fresh: "again" })).toBe(
    true,
  );
  await op("admin", "createNamed", {
    name: "Code user",
    codeDigest: "named-code",
  });
  await call("loginCode", { code: "named-code", fresh: "named-session" });
  expect((await op("named-session", "me")).admin).toBe(false);
  const named = (await op("admin", "dashboard")).people.find(
    (p) => p.name === "Code user",
  );
  await op("admin", "addAlias", {
    personId: named._id,
    address: "another@example.org",
  });
  await google("another@example.org", "alias-login");
  expect((await op("alias-login", "me")).name).toBe("Code user");
  await op("admin", "issueCode", {
    personId: named._id,
    codeDigest: "replacement",
  });
  expect(
    await call("loginCode", { code: "named-code", fresh: "old-session" }),
  ).toBe(false);
  await expect(
    google("imposter@example.org", "wrong", "temporary"),
  ).rejects.toThrow();
  await google("personal@example.org", "pilot", "temporary");
  expect(await op("pilot", "me")).toMatchObject({company:"Sky Harbour", email:"personal@example.org"});
  expect(
    (await op("admin", "dashboard")).people.filter(
      (p) => p.email === "personal@example.org",
    ),
  ).toHaveLength(0);
  await db.mutation(makeFunctionReference("seed:skyHarbour"), {});
  expect(await op("pilot", "sites")).toEqual([]);
  const report = (await op("admin", "dashboard")).reports[0];
  expect((await op("admin","preview",{company:report.company})).reports).toEqual([]);
  await op("admin", "share", { id: report._id, shared: true });
  expect((await op("admin","preview",{company:report.company})).reports).toHaveLength(1);
  expect((await op("admin","preview",{company:"Other"})).reports).toEqual([]);
  await expect(op("pilot","preview",{company:report.company})).rejects.toThrow();
  expect((await op("pilot", "report", { id: report._id })).company).toBe(
    "Sky Harbour",
  );
  await op("admin", "approve", {
    email: "visitor@example.org",
    company: "Other",
  });
  await google("visitor@example.org", "other");
  await expect(op("other", "report", { id: report._id })).rejects.toThrow();
  expect(
    (await op("admin", "dashboard")).activity.some(
      (event) => event.event === "Opened report",
    ),
  ).toBe(true);
  await op("admin", "revoke", { email: "pilot@example.org" });
  await expect(op("pilot", "report", { id: report._id })).rejects.toThrow();
});

test("Google callback binds the browser state and accepts a verified identity", async () => {
  const origin = "https://portal.example.org";
  process.env.PORTAL_ORIGIN = origin;
  process.env.WORKOS_CLIENT_ID = "test_client";
  process.env.WORKOS_API_KEY = "test_key";
  const modules = {
    ...import.meta.glob("../convex/*.js"),
    "../convex/_generated/server.js": () => import("convex/server"),
  };
  const db = convexTest(schema, modules);
  const start = await db.fetch("/api/portal/google");
  const location = new URL(start.headers.get("location"));
  expect(location.searchParams.get("provider")).toBe("GoogleOAuth");
  const state = location.searchParams.get("state");
  const callback = "/api/portal/callback?code=test&state=" + state;
  expect((await db.fetch(callback)).headers.get("location")).toContain(
    "error=google",
  );
  const nativeFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (req) => {
      expect(String(req)).toBe(
        "https://api.workos.com/user_management/authenticate",
      );
      return Response.json({
        user: {
          id: "test_subject",
          email: "visitor@example.org",
          email_verified: true,
        },
      });
    };
    const linked = await db.fetch(callback, {
      headers: { cookie: "__Host-nook-state=" + state },
    });
    expect(linked.headers.get("location")).toBe(origin + "/portal");
    const session = linked.headers
      .getSetCookie()
      .find((x) => x.startsWith("__Host-nook-session="))
      .split(";")[0];
    const me = await db.fetch("/api/portal/me", {
      method: "POST",
      headers: { origin, "content-type": "application/json", cookie: session },
      body: "{}",
    });
    expect(await me.json()).toMatchObject({ status: "pending", admin: false });
    const foreign = await db.fetch("/api/portal/me", {
      method: "POST",
      headers: {
        origin: "https://other.example.org",
        "content-type": "application/json",
        cookie: session,
      },
      body: "{}",
    });
    expect(foreign.status).toBe(403);
  } finally {
    globalThis.fetch = nativeFetch;
  }
});

test("merging a pending Google identity preserves the chosen viewer and invalidates the old session", async () => {
  const db = convexTest(schema, {...import.meta.glob("../convex/*.js"), "../convex/_generated/server.js":()=>import("convex/server")});
  const call=(name,args)=>db.mutation(makeFunctionReference("store:"+name),args);
  const op=(digest,op,input={})=>call("portal",{digest,op,input,internal:digest==="staff"});
  await call("founderLogin",{email:"hvsanghi@gmail.com",name:"Founder",subject:"founder",fresh:"staff"});
  await op("staff","createNamed",{name:"Pilot",codeDigest:"pilot-code"});
  await call("google",{email:"pilot@example.org",name:"Pilot",subject:"pilot-google",prior:"",fresh:"pending"});
  const {people}=await op("staff","dashboard");
  const keep=people.find(p=>p.name==="Pilot" && !p.email)._id;
  const from=people.find(p=>p.email==="pilot@example.org")._id;
  await expect(op("pending","mergeUsers",{from,keep})).rejects.toThrow();
  await op("staff","mergeUsers",{from,keep});
  await expect(op("pending","me")).rejects.toThrow();
  await call("google",{email:"pilot@example.org",name:"Pilot",subject:"pilot-google",prior:"",fresh:"google"});
  expect(await op("google","me")).toMatchObject({status:"approved",admin:false});
  expect(await call("loginCode",{code:"pilot-code",fresh:"code"})).toBe(true);
  expect((await op("staff","activityPage")).page.some(x=>x.event==="Merged accounts")).toBe(true);
  expect((await op("staff","dashboard")).aliases.find(x=>x.email==="pilot@example.org").person).toBe(keep);
});

test.each([
  ["approved","Sky Harbour",true,"Sky Harbour"],
  ["approved",undefined,true,""],
  ["pending","Sky Harbour",false,""],
  ["revoked","Sky Harbour",false,""],
  ["declined","Sky Harbour",false,""],
])("person preview respects %s membership in %s",async(status,company,member,visibleCompany)=>{
  const db=convexTest(schema,{...import.meta.glob("../convex/*.js"),"../convex/_generated/server.js":()=>import("convex/server")});
  const call=(key,args)=>db.mutation(makeFunctionReference("store:"+key),args);
  await call("founderLogin",{email:"hvsanghi@gmail.com",subject:"founder",name:"Founder",fresh:"staff"});
  const person=await db.run(ctx=>ctx.db.insert("people",{name:"Sample viewer",role:"viewer",status,company,epoch:1,logins:0}));
  const view=await call("portal",{internal:true,digest:"staff",op:"preview",input:{person,company:"Unrelated"}});
  expect(view).toMatchObject({member,company:visibleCompany});
  const actor=await db.run(ctx=>ctx.db.get(person));
  expect(actor.logins).toBe(0);
  const events=await db.run(ctx=>ctx.db.query("activity").collect());
  expect(events.find(e=>e.event==="Previewed workspace").person).not.toBe(person);
});

test("pre-cutover shared administrator sessions lose authority",async()=>{
  const db=convexTest(schema,{...import.meta.glob("../convex/*.js"),"../convex/_generated/server.js":()=>import("convex/server")});
  await db.run(async ctx=>{
    const person=await ctx.db.insert("people",{name:"Nook Administrator",role:"admin",status:"approved",epoch:1,logins:1});
    await ctx.db.insert("sessions",{person,digest:"legacy",verified:true,epoch:1,expires:Date.now()+60000});
  });
  for(const internal of [true,false]) await expect(db.mutation(makeFunctionReference("store:portal"),{digest:"legacy",op:"dashboard",internal,input:{}})).rejects.toThrow();
});

test("founder Google sign-in reuses the registered callback and requires internal state",async()=>{
  const portal="https://app.nookinfra.com", internal="https://internal.nookinfra.com";
  process.env.PORTAL_ORIGIN=portal; process.env.WORKOS_CLIENT_ID="client"; process.env.WORKOS_API_KEY="test";
  const db=convexTest(schema,{...import.meta.glob("../convex/*.js"),"../convex/_generated/server.js":()=>import("convex/server")});
  const start=await db.fetch("/api/internal/google");
  const auth=new URL(start.headers.get("location")),state=auth.searchParams.get("state");
  expect(auth.searchParams.get("redirect_uri")).toBe(portal+"/api/portal/callback");
  const relay=await db.fetch("/api/portal/callback?state="+state+"&code=test&next=https://example.org");
  const target=new URL(relay.headers.get("location"));
  expect(target.origin).toBe(internal);
  expect(target.searchParams.has("next")).toBe(false);
  expect(relay.headers.has("set-cookie")).toBe(false);
  const path=target.pathname+target.search;
  expect((await db.fetch(path)).headers.get("location")).toContain("error=google");
  const native=globalThis.fetch;
  try{
    for(const [email,verified,allowed] of [["other@example.org",true,false],["hvsanghi@gmail.com",false,false],["hvsanghi@gmail.com",true,true],["harshdubey@gmail.com",false,false],["harshdubey@gmail.com",true,true]]){
      globalThis.fetch=async()=>Response.json({user:{id:email,email,email_verified:verified}});
      const result=await db.fetch(path,{headers:{cookie:"__Host-nook-state="+state}});
      expect(result.headers.get("location")).toBe(internal+(allowed ? "/portal" : "/login?error=google&reason=" + (verified ? "account_unavailable" : "unverified")));
      expect(result.headers.has("set-cookie")).toBe(allowed);
    }
  }finally{globalThis.fetch=native;}
});

test("founders have separate audit identities", async () => {
  const db = convexTest(schema, {...import.meta.glob("../convex/*.js"), "../convex/_generated/server.js":()=>import("convex/server")});
  for (const [email, subject] of [["hvsanghi@gmail.com","sanghi"], ["harshdubey@gmail.com","dubey"]]) {
    await db.mutation(makeFunctionReference("store:founderLogin"), {email, subject, name:"Harsh", fresh:subject});
    const me = await db.mutation(makeFunctionReference("store:portal"), {op:"me", digest:subject, internal:true, input:{}});
    expect(me.admin).toBe(true);
  }
  const events = await db.run(ctx=>ctx.db.query("activity").collect());
  expect(new Set(events.filter(e=>e.event==="Signed in").map(e=>e.person)).size).toBe(2);
});


test("members can override a company default and return to inheritance independently",async()=>{
  const db=convexTest(schema,{...import.meta.glob("../convex/*.js"),"../convex/_generated/server.js":()=>import("convex/server")});
  const call=(name,args)=>db.mutation(makeFunctionReference("store:"+name),args);
  await call("founderLogin",{email:"hvsanghi@gmail.com",subject:"sanghi",name:"Founder",fresh:"staff"});
  const op=(action,input)=>call("portal",{internal:true,digest:"staff",op:action,input});
  const people=await db.run(async ctx=>Promise.all(["A","B"].map(name=>ctx.db.insert("people",{name,status:"pending",role:"viewer",company:"Example",epoch:1,logins:0}))));
  await op("saveAccount",{name:"Example",accountType:"Site",status:"Active",create:true});
  await op("saveUser",{personId:people[0],company:"Example",status:"approved"});
  await op("approve",{personId:people[1],company:"Example"});
  await op("saveUser",{personId:people[1],company:"Example",status:"approved",memberType:"General"});
  expect((await op("preview",{person:people[0]})).accountType).toBe("Site");
  expect((await op("preview",{person:people[1]}))).toMatchObject({company:"Example",accountType:"General"});
  await op("saveAccount",{name:"Example",accountType:"Customer",status:"Active",previousType:"Site",previousStatus:"Active"});
  expect((await op("preview",{person:people[1]})).accountType).toBe("General");
  await op("saveUser",{personId:people[1],company:"Example",status:"approved",memberType:""});
  expect((await op("preview",{person:people[1]})).accountType).toBe("Customer");
  await expect(op("approve",{personId:people[1],expectedStatus:"pending",company:"Example"})).rejects.toThrow();
});


test("pilot accounts mirror published studies and keep distinct settings and membership",async()=>{
  const db=convexTest(schema,{...import.meta.glob("../convex/*.js"),"../convex/_generated/server.js":()=>import("convex/server")});
  const call=(name,args)=>db.mutation(makeFunctionReference("store:"+name),args);
  const op=(digest,op,input={})=>call("portal",{digest,internal:digest==="staff",op,input});
  const sky="Sky Harbour", copy="Sky Harbour sample";
  const {tal,dubey,report}=await db.run(async({db})=>{
    const add=(name,extra={})=>db.insert("people",{name,role:"viewer",status:"approved",epoch:1,logins:0,company:sky,...extra});
    const tal=await add("Tal"), dubey=await add("Harsh Dubey");
    await db.insert("loginCodes",{person:dubey,digest:"dubey-code"});
    await add("Harshvardhan Sanghi",{email:"hvsanghi@gmail.com"});
    await add("Harsh Dubey",{email:"unrelated@example.com",subject:"unrelated"});
    const report=await db.insert("reports",{company:sky,site:"Nashville",version:"v1",summary:"",rows:[],shared:true});
    return {tal,dubey,report};
  });
  await call("founderLogin",{email:"hvsanghi@gmail.com",subject:"staff",name:"Founder",fresh:"staff"});
  await call("loginCode",{code:"dubey-code",fresh:"pilot"});
  expect((await op("pilot","me")).company).toBe(copy);
  const dashboard=await op("staff","dashboard");
  expect(dashboard.people.find(p=>p.email==="hvsanghi@gmail.com").isFounder).toBe(true);
  expect(dashboard.people.find(p=>p.subject==="unrelated").isFounder).toBe(false);
  expect(dashboard.people.filter(p=>p.company===copy)).toHaveLength(2);
  expect(dashboard.people.find(p=>p._id===tal).company).toBe(sky);
  expect(dashboard.people.find(p=>p.subject==="unrelated").company).toBe(sky);
  expect(await op("pilot","sites")).toHaveLength(1);
  expect((await op("pilot","report",{id:report})).site).toBe("Nashville");
  await op("staff","share",{id:report,shared:false});
  await expect(op("pilot","report",{id:report})).rejects.toThrow();
  expect((await op("staff","preview",{company:copy})).reports).toEqual([]);
  const update={name:copy,previousType:"Site",previousStatus:"Active",accountType:"Customer",status:"On hold"};
  await expect(op("pilot","saveAccount",update)).rejects.toThrow();
  await op("staff","saveAccount",update);
  await expect(op("staff","saveAccount",update)).rejects.toThrow();
  expect((await op("staff","dashboard")).companyProfiles.find(p=>p.name===sky)).toMatchObject({accountType:"Site",status:"Active"});
  expect((await op("pilot","me")).accountType).toBe("Customer");
  await op("staff","saveUser",{personId:dubey,expectedStatus:"approved",company:sky,status:"approved"});
  expect((await op("staff","dashboard")).people.find(p=>p._id===dubey).company).toBe(sky);
});

test("renaming the live mirror preserves its profile, memberships and existing preview links", async()=>{
  const db=convexTest(schema,{...import.meta.glob("../convex/*.js"),"../convex/_generated/server.js":()=>import("convex/server")});
  const legacy="Sky Harbour Copy", sample="Sky Harbour sample";
  const profile=await db.run(async({db})=>{
    const id=await db.insert("companyProfiles",{name:legacy,accountType:"Site",status:"Active",membershipsInitialized:true});
    for(const name of ["A","B"]) await db.insert("people",{name,company:legacy,role:"viewer",status:"approved",epoch:1,logins:0});
    await db.insert("reports",{company:"Sky Harbour",site:"New publication",version:"v1",summary:"",rows:[],shared:true});
    return id;
  });
  const call=(name,args)=>db.mutation(makeFunctionReference("store:"+name),args);
  await call("founderLogin",{email:"hvsanghi@gmail.com",subject:"staff",name:"Founder",fresh:"staff"});
  const op=(op,input={})=>call("portal",{digest:"staff",op,internal:true,input});
  for(const name of [legacy,sample]){
    const preview=await op("preview",{company:name});
    expect(preview.company).toBe(sample);
    expect(preview.reports.map(r=>r.site)).toEqual(["New publication"]);
  }
  const data=await op("dashboard");
  expect(data.companyProfiles.find(p=>p._id===profile)).toMatchObject({name:sample,status:"Active"});
  expect(data.people.filter(p=>p.company===sample)).toHaveLength(2);
  expect(data.companyProfiles.some(p=>p.name===legacy)).toBe(false);
});

test("Google sign-in switches from a saved personal-code session to the selected Google identity", async () => {
  const origin = "https://app.nookinfra.com";
  process.env.PORTAL_ORIGIN = origin;
  process.env.WORKOS_CLIENT_ID = "test";
  process.env.WORKOS_API_KEY = "test";
  const db = convexTest(schema, {...import.meta.glob("../convex/*.js"), "../convex/_generated/server.js": () => import("convex/server")});
  const code = "abcdefghjkmn";
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code))), b => b.toString(16).padStart(2,"0")).join("");
  await db.run(async ctx => {
    const person = await ctx.db.insert("people", {name:"Tal", role:"viewer", status:"approved", company:"Sky Harbour", epoch:1, logins:0});
    await ctx.db.insert("loginCodes", {person, digest});
  });
  const post = (op, input, cookie = "") => db.fetch("/api/portal/" + op, {
    method:"POST", headers:{origin, "content-type":"application/json", cookie}, body:JSON.stringify(input),
  });
  const cookieFrom = (res, name) => res.headers.getSetCookie().find(x=>x.startsWith("__Host-nook-" + name + "=")).split(";")[0];
  const old = cookieFrom(await post("code", {code}), "session");
  expect(await (await post("me", {}, old)).json()).toMatchObject({name:"Tal", company:"Sky Harbour"});
  const start = await db.fetch("/api/portal/google", {headers:{cookie:old}});
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const callback = "/api/portal/callback?code=test&state=" + encodeURIComponent(state);
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({error:"temporarily_unavailable"}, {status:503});
    const cookies = {headers:{cookie:old + "; " + cookieFrom(start,"state")}};
    expect((await db.fetch(callback, cookies)).headers.get("location")).toContain("/login?error=");
    expect(await (await post("me", {}, old)).json()).toMatchObject({name:"Tal"});
    globalThis.fetch = async () => Response.json({user:{id:"verified-founder", email_verified:true, email:"hvsanghi@gmail.com", first_name:"Harsh"}});
    const retry = await db.fetch("/api/portal/google", {headers:{cookie:old}});
    const retryState = new URL(retry.headers.get("location")).searchParams.get("state");
    const completed = await db.fetch("/api/portal/callback?code=fresh&state=" + retryState, {headers:{cookie:old + "; " + cookieFrom(retry,"state")}});
    expect(completed.headers.get("location")).toBe(origin + "/portal");
    const fresh = cookieFrom(completed,"session");
    expect(await (await post("me", {}, fresh)).json()).toMatchObject({email:"hvsanghi@gmail.com", company:"Sky Harbour sample", admin:false});
    expect((await post("me", {}, old)).ok).toBe(false);
    expect(await (await post("me", {}, cookieFrom(await post("code",{code}), "session"))).json()).toMatchObject({name:"Tal", company:"Sky Harbour"});
  } finally { globalThis.fetch = realFetch; }
});

test("linking an invitation still requires its own account; a fresh sign-in receives only its own permissions", async () => {
  const db = convexTest(schema, {...import.meta.glob("../convex/*.js"), "../convex/_generated/server.js": () => import("convex/server")});
  const call = (name,args) => db.mutation(makeFunctionReference("store:" + name),args);
  await db.run(async ctx => {
    const person = await ctx.db.insert("people", {email:"tal@example.org", name:"Tal", role:"viewer", status:"approved", company:"Sky Harbour", epoch:1, logins:0});
    await ctx.db.insert("invites",{digest:"invitation",person,expires:Date.now()+60000,used:false,epoch:1});
  });
  await call("redeem",{code:"invitation",fresh:"invite-session"});
  const google = (email,intent,prior,fresh) => call("google",{email,subject:email,name:email,intent,prior,fresh});
  await expect(google("other@example.org","link","invite-session","unrelated")).rejects.toThrow();
  await expect(google("tal@example.org","link","expired-session","invalid")).rejects.toThrow();
  await google("tal@example.org","link","invite-session","tal");
  await google("other@example.org","signin","tal","other");
  const me = await call("portal",{op:"me",digest:"other",input:{}});
  expect(me).toMatchObject({email:"other@example.org",status:"pending",admin:false});
  expect(me.company).toBeFalsy();
  await expect(call("portal",{op:"sites",digest:"other",input:{}})).rejects.toThrow();
});

test("missing Google setup does not disable personal-code sessions or signing out", async () => {
  const db = convexTest(schema, {...import.meta.glob("../convex/*.js"), "../convex/_generated/server.js": () => import("convex/server")});
  const secret = process.env.WORKOS_API_KEY;
  const origin = "https://app.nookinfra.com";
  process.env.PORTAL_ORIGIN = origin;
  delete process.env.WORKOS_API_KEY;
  try {
    const request = {method:"POST", headers:{origin,"content-type":"application/json"}, body:"{}"};
    expect((await db.fetch("/api/portal/google")).headers.get("location")).toBe(origin + "/login?error=google&reason=provider");
    expect((await db.fetch("/api/portal/me",request)).status).toBe(401);
    const logout = await db.fetch("/api/portal/logout",request);
    expect(logout.ok).toBe(true);
    expect(logout.headers.getSetCookie().some(c=>c.startsWith("__Host-nook-session=;") && c.includes("Max-Age=0"))).toBe(true);
  } finally { if (secret === undefined) delete process.env.WORKOS_API_KEY; else process.env.WORKOS_API_KEY = secret; }
});
