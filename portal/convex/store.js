import { qualifyAssessment } from '../../src/assessment/review.mjs';
import { assessmentReference } from './assessmentReference';
import { internalMutationGeneric as mutation, makeFunctionReference } from "convex/server";
import { ConvexError, v } from "convex/values";
import { founderEmails, canManage, canReadReport, emailKey, validSession, original, mirror, previousMirrorName, accountName, studySource } from "./policy";
const DAY = 86400000;
function clean(v, n = 500) {
  if (typeof v !== "string" || v.length > n) throw Error("Invalid field");
  return v.trim();
}
const by = (db, table, field, value) =>
  db
    .query(table)
    .withIndex(field, (q) => q.eq(field, value))
    .unique();
const log = (db, person, event, detail = "") =>
  db.insert("activity", { person, event, detail });
const accountTypes = ["General","Customer","Site"];
const accountStatuses = ["Prospect","Active","On hold","Archived"];
// Existing code-only pilot logins were created by staff. Google display names are untrusted.
async function initializeAccounts(db) {
  let copy = await by(db,"companyProfiles","name",mirror);
  if (!copy) {
    const legacy = await by(db,"companyProfiles","name",previousMirrorName);
    if (legacy) {
      await db.patch(legacy._id,{name:mirror});
      for (const person of await db.query("people").filter(q=>q.eq(q.field("company"),previousMirrorName)).collect()) {
        await db.patch(person._id,{company:mirror});
      }
      copy = legacy;
    }
  }
  if (copy?.membershipsInitialized) return;
  const sky = await by(db,"companyProfiles","name",original);
  if (!sky) await db.insert("companyProfiles",{name:original,accountType:"Site",status:"Active"});
  if (copy) await db.patch(copy._id,{membershipsInitialized:true});
  else await db.insert("companyProfiles",{name:mirror,accountType:sky?.accountType || "Site",status:sky?.status || "Active",membershipsInitialized:true});
  const people = await db.query("people").collect();
  const legacyNames = ["Harsh Dubey","Harsh Sanghi","Harshvardhan Sanghi"];
  const candidates = people.filter(p=>p.role==="viewer" && p.status==="approved");
  const recipients = new Set();
  for (const email of founderEmails) {
    const alias = await by(db,"aliases","email",email);
    const person = candidates.find(p=>p.email===email || p._id===alias?.person);
    if (person) recipients.add(person);
  }
  for (const name of legacyNames) {
    const matches = candidates.filter(p=>p.name===name && p.company===original && !p.email && !p.subject);
    if (matches.length===1 && await by(db,"loginCodes","person",matches[0]._id)) recipients.add(matches[0]);
  }
  for (const person of recipients) {
    if (person.company === mirror) continue;
    await db.patch(person._id,{company:mirror});
    await log(db,person._id,"Assigned account",mirror);
  }
}
async function configuredType(db, person) {
  return person.company ? person.memberType || (await by(db,"companyProfiles","name",person.company))?.accountType : person.accountType;
}
async function issue(db, p, digest, verified, founderEmail, googleEmail) {
  await db.insert("sessions", {
    person: p._id,
    digest,
    verified,
    ...(founderEmail ? { founderEmail } : {}),
    ...(googleEmail ? { googleEmail } : {}),
    epoch: p.epoch,
    expires: Date.now() + (verified ? 7 * DAY : 1800000),
  });
  if (verified && p.status === "approved") {
    await db.patch(p._id, {
      logins: p.logins + 1,
      lastLogin: Date.now(),
      lastActive: Date.now(),
    });
    await log(db, p._id, "Signed in");
  }
}
export async function context(db, digest) {
  if (!digest) return null;
  const session = await by(db, "sessions", "digest", digest);
  const person = session && (await db.get(session.person));
  return validSession(session, person, Date.now()) ? { person, session } : null;
}
export const google = mutation({
  args: {
    email: v.string(),
    name: v.string(),
    subject: v.string(),
    prior: v.string(),
    intent: v.optional(v.union(v.literal("signin"), v.literal("link"))),
    fresh: v.string(),
  },
  handler: async ({ db }, a) => {
    const email = emailKey(a.email),
      prior = await context(db, a.prior);
    const alias = await by(db, "aliases", "email", email);
    let p = alias
      ? await db.get(alias.person)
      : await by(db, "people", "email", email);
    // A normal sign-in selects the verified Google identity independently of
    // any remembered code session. Linking an invitation must match its person.
    if (a.intent === "link" && !prior) throw new ConvexError("invite_expired");
    if (a.intent !== "signin" && prior && prior.person._id !== p?._id)
      throw new ConvexError("invited_account");

    if (!p) {

      const id = await db.insert("people", {
        email,
        name: a.name,
        subject: a.subject,
        status: founderEmails.has(email) ? "approved" : "pending",
        ...(founderEmails.has(email) ? { company: mirror } : {}),
        role: "viewer",
        epoch: 1,
        logins: 0,
      });
      p = await db.get(id);
      await log(db, id, founderEmails.has(email) ? "Assigned account" : "Access requested", founderEmails.has(email) ? mirror : "");
    } else {
      if (
        p.role === "admin" || ["declined", "revoked"].includes(p.status) ||
        ((alias || p).subject && (alias || p).subject !== a.subject)
      )
        throw new ConvexError("account_unavailable");
      if (alias) await db.patch(alias._id, { subject: a.subject });
      else await db.patch(p._id, { subject: a.subject, name: a.name });
    }
    if (prior) await db.delete(prior.session._id);
    await issue(db, p, a.fresh, true, undefined, email);
  },
});
async function setCode(db, person, digest) {
  const old = await by(db, "loginCodes", "person", person);
  if (old) await db.delete(old._id);
  if (await by(db, "loginCodes", "digest", digest))
    throw Error("Please try again");
  await db.insert("loginCodes", { person, digest });
}

export const founderLogin = mutation({
  args: { email: v.string(), subject: v.string(), name: v.string(), fresh: v.string() },
  handler: async ({ db }, { email, subject, name, fresh }) => {
    const address = emailKey(email);
    if (!subject || !founderEmails.has(address)) throw new ConvexError("account_unavailable");
    let person = await by(db, "people", "founderSubject", subject);
    if (!person) {
      const id = await db.insert("people", {
        founderSubject: subject, name: name || address, role: "admin",
        status: "approved", epoch: 1, logins: 0,
      });
      person = await db.get(id);
    }
    if (person.status !== "approved") throw new ConvexError("account_unavailable");
    await issue(db, person, fresh, true, address);
  },
});

export const loginCode = mutation({
  args: { code: v.string(), fresh: v.string(), adminLogin: v.optional(v.boolean()) },
  handler: async ({ db }, { code, fresh, adminLogin }) => {
    const bucket = code.slice(0, 1),
      minute = Math.floor(Date.now() / 60000);
    const attempts = await by(db, "attempts", "bucket", bucket);
    if (attempts?.minute === minute && attempts.count >= 60) return false;
    const credential = await by(db, "loginCodes", "digest", code);
    const person = credential && (await db.get(credential.person));
    if (adminLogin || !person || person.status !== "approved" || person.role === "admin") {
      const count = attempts?.minute === minute ? attempts.count + 1 : 1;
      if (attempts) await db.patch(attempts._id, { minute, count });
      else await db.insert("attempts", { bucket, minute, count });
      return false;
    }
    await issue(db, person, fresh, true);
    return true;
  },
});
export const redeem = mutation({
  args: { code: v.string(), fresh: v.string() },
  handler: async ({ db }, a) => {
    const invite = await by(db, "invites", "digest", a.code);
    if (!invite || invite.used || invite.expires <= Date.now())
      throw Error("Invalid or expired invitation");
    const p = await db.get(invite.person);
    if (!p || p.status !== "approved" || p.epoch !== invite.epoch)
      throw Error("Invalid invitation");
    await db.patch(invite._id, { used: true });
    await issue(db, p, a.fresh, false);
    await log(db, p._id, "Invite code redeemed");
  },
});
export const portal = mutation({
  args: { digest: v.string(), op: v.string(), input: v.any(), internal: v.optional(v.boolean()) },
  handler: async ({ db, scheduler }, a) => {
    const ctx = await context(db, a.digest);
    if (!ctx) {
      if (a.op === "logout") return true;
      if (a.op === "me") throw new ConvexError("signed_out");
      throw Error("Sign in required");
    }
    let p = ctx.person;
    const s = ctx.session,
      i = a.input;
    if (Boolean(s.founderEmail) !== Boolean(a.internal)) throw Error("Wrong portal");
    if (a.op === "logout") {
      await db.delete(s._id);
      await log(db,p._id,"Signed out");
      return true;
    }
    if (s.verified && (a.op === "me" || canManage(p,s))) {
      await initializeAccounts(db);
      p = await db.get(p._id);
    }
    if (a.op === "me") {
      if (Date.now() - (p.lastActive || 0) > 300000)
        await db.patch(p._id, { lastActive: Date.now() });
      return {
        name: s.verified ? p.name : "Invited guest",
        email: s.verified ? s.founderEmail || s.googleEmail || p.email || null : null,
        status: p.status,
        linked: s.verified,
        company: s.verified ? p.company : null,
        accountType: s.verified ? (await configuredType(db,p) || null) : null,
        admin: canManage(p, s),
      };
    }
    if (a.op === "request" && p.status === "pending") {
      await db.patch(p._id, { description: clean(i.note) });
      return true;
    }
    if (p.status !== "approved" || !s.verified)
      throw Error("Verified membership required");
    if (a.op === "view") {
      const page = clean(i.page,100);
      if (!["What is Nook","For Site Owners","Assess Your Site","Need compute?","Site Owners","Want compute?","One Compute","Sites","Studies",p.company].includes(page))
        throw Error("Unknown page");
      await log(db,p._id,"Viewed page",page);
      return true;
    }
    if (a.op === "sites") {
      if (!p.company) return [];
      const reports = await db
        .query("reports")
        .withIndex("company", (q) => q.eq("company", studySource(p.company)))
        .collect();
      return reports
        .filter((r) => canReadReport(p, s, r))
        .map((r) => ({ id: r._id, site: r.site, version: r.version }));
    }
    if (a.op === "report") {
      const id = db.normalizeId("reports", clean(i.id)),
        r = id && (await db.get(id));
      if (!canReadReport(p, s, r)) throw Error("Report unavailable");
      await log(db, p._id, "Opened report", r.site + " · " + r.version);
      return r;
    }
    if (a.op === "submit") {
      const fields = {};
      for (const k of [
        "site",
        "address",
        "utility",
        "connection",
        "consumption",
        "future",
        "internet",
        "zoning",
        "notes",
      ])
        fields[k] = clean(i[k] || "", k === "notes" ? 2000 : 300);
      if (!fields.site || !fields.address)
        throw Error("Missing site or address");
      if (i.requestId !== undefined) {
        if (typeof i.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(i.requestId))
          throw Error("Invalid submission ID");
        fields.requestId=i.requestId;
        const description=clean(i.description || "",1200);
        if(!description && studySource(p.company)!=="Sky Harbour") throw Error("Enter a site description");
        if(description) fields.description=description;
        const existing=await db.query("submissions").withIndex("personRequest", q=>q.eq("person",p._id).eq("requestId",i.requestId)).first();
        if(existing) return true;
      }
      await db.insert("submissions", { ...fields, person: p._id });
      await log(db,p._id,"Submitted site",fields.site);
      return true;
    }
    if (a.op === "setSiteRequestVisibility") {
      if (studySource(p.company) !== "Sky Harbour" || typeof i.hidden !== "boolean")
        throw Error("Site request unavailable");
      const requestId = clean(i.requestId, 36);
      const row = requestId && await db.query("submissions")
        .withIndex("personRequest", q => q.eq("person", p._id).eq("requestId", requestId)).unique();
      if (!row) throw Error("Site request unavailable");
      await db.patch(row._id, {hiddenFromSites: i.hidden});
      return true;
    }
    if (a.op === "mine")
      return db
        .query("submissions")
        .withIndex("person", (q) => q.eq("person", p._id))
        .order("desc")
        .take(100);
    if (!canManage(p, s)) throw Error("Administrator access required");
    if (a.op === "assessmentList") {
      const page=await db.query("assessments").order("desc").paginate({numItems:30,cursor:i.cursor||null});
      const summaries=[];
      for(const row of page.page){
        summaries.push({id:row._id,reference:await assessmentReference(db,row),site:row.answers.site,status:row.status,date:row._creationTime});
      }
      return {...page,page:summaries};
    }
    if (["assessmentDetail","assessmentFile","assessmentRetry","assessmentSettings"].includes(a.op)) {
      const id=db.normalizeId("assessments",String(i.id)), row=id && await db.get(id);
      if (!row) throw Error("Unknown assessment");
      if (a.op==="assessmentFile") {
        if (i.index==="profile" && row.profile) return {blob:row.profile,name:"normalized-load.json"};
        const f=row.files[Number(i.index)];
        if (!f) throw Error("Unknown attachment");
        return {blob:f.blob,name:f.name};
      }
      if (a.op==="assessmentSettings" || a.op==="assessmentRetry") {
        if(a.op==="assessmentSettings"){
          const bounds={capacityKW:[0.001,1e6],futureKW:[0,1e6],energyRate:[0,10],demandRate:[0,1000],gpuHourRate:[0,1000],utilizationPct:[0,100]};
          const note=clean(i.note,500);
          if(i.revision!==row.revision || !note || !i.overrides || typeof i.overrides!=="object" || Array.isArray(i.overrides)) throw Error("Reload the assessment and include a source.");
          for(const [key,value] of Object.entries(i.overrides)){
            if(!Object.hasOwn(bounds,key)||!Number.isFinite(value)||value<bounds[key][0]||value>bounds[key][1]) throw Error("Invalid model input");
          }
          await db.patch(id,{overrides:i.overrides,overrideNote:note});
          await log(db,p._id,"Updated assessment inputs",row.answers.site+" · "+note);
        }
        const revision=row.revision+1;
        await db.patch(id,{revision,status:"queued"});
        await scheduler.runAfter(0,makeFunctionReference("processAssessment:process"),{id,revision});
        return true;
      }
      const evidence=await Promise.all(row.files.map(async f=>({kind:f.kind,name:f.name,sha256:(await db.system.get(f.blob))?.sha256})));
      return {screen:qualifyAssessment(row,evidence),reference:await assessmentReference(db,row),answers:row.answers,status:row.status,revision:row.revision,overrides:row.overrides||{},overrideNote:row.overrideNote||"",report:row.status==="queued"?null:row.report||null,normalized:Boolean(row.profile),
        files:row.files.map(({kind,name,size})=>({kind,name,size}))};
    }
    if (a.op === "preview") {
      const viewer = i.person ? await db.get(db.normalizeId("people", clean(i.person))) : null;
      if (i.person && (!viewer || viewer.role !== "viewer")) throw Error("Unknown viewer");
      const member = viewer ? viewer.status === "approved" : !i.public;
      const company = member ? (viewer ? viewer.company : accountName(clean(i.company || "", 200))) || "" : "";
      const submissions = member && viewer ? await db.query("submissions").withIndex("person", q=>q.eq("person",viewer._id)).order("desc").take(100) : [];
      const reports = company ? await db.query("reports").withIndex("company", q => q.eq("company", studySource(company))).collect() : [];
      await log(db, p._id, "Previewed workspace", company || "General access");
      return {member, company, accountType: member ? (await configuredType(db, viewer || {company}) || null) : null, name:viewer?.name || "", status:viewer?.status || "", submissions, reports:reports.filter(r => canReadReport({role:"viewer", status:"approved", company}, {verified:true}, r))};
    }
    if (a.op === "saveAccount") {
      const name = accountName(clean(i.name,100));
      if (!name || !accountTypes.includes(i.accountType) || !accountStatuses.includes(i.status)) throw Error("Invalid account");
      const profile = await by(db,"companyProfiles","name",name);
      if (i.create && (profile || (await db.query("companyProfiles").collect()).some(p=>p.name.toLowerCase()===name.toLowerCase()))) throw Error("Account already exists");
      if (!i.create && ((profile?.accountType || "General") !== i.previousType || (profile?.status || "Active") !== i.previousStatus))
        throw Error("Account changed. Refresh and try again.");
      const fields = {accountType:i.accountType,status:i.status};
      if (profile) await db.patch(profile._id,fields);
      else await db.insert("companyProfiles",{name,...fields});
      await log(db,p._id,"Updated account",[name,i.accountType,i.status].join(" · "));
      return true;
    }
    if (a.op === "activityPage") {
      return db.query("activity").order("desc").paginate({cursor: i.cursor || null, numItems: 100});
    }
    if (a.op === "mergeUsers") {
      const keep = await db.get(db.normalizeId("people", clean(i.keep)));
      const from = await db.get(db.normalizeId("people", clean(i.from)));
      if (!keep || !from || keep._id === from._id || keep.role !== "viewer" || from.role !== "viewer" ||
          keep.status !== "approved" || !["approved","pending"].includes(from.status)) throw Error("Ineligible accounts");
      if (from.email) {
        const email = emailKey(from.email);
        if (await by(db,"aliases","email",email)) throw Error("Address already linked");
        await db.insert("aliases",{person:keep._id,email,...(from.subject ? {subject:from.subject} : {})});
      }
      for (const alias of await db.query("aliases").filter(q=>q.eq(q.field("person"),from._id)).collect())
        await db.patch(alias._id,{person:keep._id});
      for (const table of ["submissions","activity"]) {
        for (const row of await db.query(table).withIndex("person",q=>q.eq("person",from._id)).collect())
          await db.patch(row._id,{person:keep._id});
      }
      const obsoleteCode = await by(db,"loginCodes","person",from._id);
      if (obsoleteCode) await db.delete(obsoleteCode._id);
      // Old sessions and invitations require a live person record and consequently expire.
      await db.patch(keep._id,{logins:keep.logins+from.logins,
        lastLogin:Math.max(keep.lastLogin||0,from.lastLogin||0)||undefined,
        lastActive:Math.max(keep.lastActive||0,from.lastActive||0)||undefined});
      await db.delete(from._id);
      await log(db,p._id,"Merged accounts",(from.email || from.name) + " into " + (keep.email || keep.name));
      return true;
    }
    if (a.op === "dashboard") {
      const people = await db.query("people").order("desc").collect();
      const aliases = await db.query("aliases").collect();
      const founderAliases = new Set(aliases.filter(a=>founderEmails.has(emailKey(a.email))).map(a=>a.person));
      return {
        companyProfiles: await db.query("companyProfiles").collect(),
        people: people.map(person=>({...person,isFounder:Boolean(person.founderSubject) ||
          founderEmails.has(emailKey(person.email)) || founderAliases.has(person._id)})),
        aliases,
        activity: await db.query("activity").order("desc").take(150),
        reports: await db.query("reports").take(150),
        submissions: await db.query("submissions").order("desc").take(150),
      };
    }
    if (a.op === "share") {
      const id = db.normalizeId("reports", clean(i.id));
      if (!id || typeof i.shared !== "boolean") throw Error("Invalid report");
      await db.patch(id, { shared: i.shared });
      await log(db, p._id, i.shared ? "Shared report" : "Withdrew report", id);
      return true;
    }
    if (a.op === "createNamed") {
      const name = clean(i.name, 100);
      if (!name) throw Error("Enter a name");
      const person = await db.insert("people", {
        name,
        status: "approved",
        role: "viewer",
        epoch: 1,
        logins: 0,
      });
      await setCode(db, person, i.codeDigest);
      await log(db, p._id, "Created code login", name);
      return true;
    }
    const email = emailKey(clean(i.email || "", 254));
    const targetId = i.personId && db.normalizeId("people", clean(i.personId));
    let target = targetId
      ? await db.get(targetId)
      : await by(db, "people", "email", email);
    if (!target && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw Error("Invalid email");
    if (await by(db, "aliases", "email", email))
      throw Error("Use the primary account address");
    if (["addAlias", "removeAlias", "issueCode"].includes(a.op)) {
      if (!target || target.status !== "approved")
        throw Error("Approved account required");
      if (target.role === "admin")
        throw Error("Administrator protected");
      if (a.op === "issueCode") {
        await setCode(db, target._id, i.codeDigest);
        await log(db, p._id, "Issued invitation code", email);
        return true;
      }
      const address = emailKey(clean(i.address, 254));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
        throw Error("Invalid email");
      const existing = await by(db, "aliases", "email", address);
      if (a.op === "addAlias") {
        if (existing || (await by(db, "people", "email", address)))
          throw Error("Address already assigned");
        await db.insert("aliases", { person: target._id, email: address });
      } else {
        if (!existing || existing.person !== target._id)
          throw Error("Unknown address");
        await db.delete(existing._id);
        await db.patch(target._id, { epoch: target.epoch + 1 });
      }
      await log(db, p._id, a.op, email + " · " + address);
      return true;
    }
    if (target?.role === "admin") throw Error("Administrator protected");
    const company = accountName(clean(i.company || "", 100)) || undefined;
    if (i.expectedStatus && target?.status !== i.expectedStatus) throw Error("Status changed. Refresh and try again.");
    if (a.op === "saveUser") {
      if (!target || ((!company || i.accountType !== undefined) && !accountTypes.includes(i.accountType))) throw Error("Invalid profile");
      const status = i.status;
      if (status !== target.status && !(status === "approved" ||
          (target.status === "pending" && status === "declined") ||
          (target.status === "approved" && status === "revoked"))) throw Error("Invalid status change");
      if (i.memberType !== undefined && i.memberType !== "" && !accountTypes.includes(i.memberType)) throw Error("Invalid member type");
      const previousType = company === target.company ? target.memberType : undefined;
      const memberType = company ? (i.memberType ?? i.accountType ?? previousType) || undefined : undefined;
      if (company && !await by(db,"companyProfiles","name",company))
        await db.insert("companyProfiles",{name:company,accountType:"General"});
      const accessChanged = company !== target.company || status !== target.status;
      await db.patch(target._id,{company,status,memberType,accountType:company ? undefined : i.accountType,epoch:target.epoch + Number(accessChanged)});
      if (status !== "approved") {
        const code = await by(db,"loginCodes","person",target._id);
        if (code) await db.delete(code._id);
      }
      await log(db,p._id,"Updated user", [target.name || target.email,company,memberType || i.accountType,status].filter(Boolean).join(" · "));
      return true;
    }
    if (!["invite", "approve", "decline", "revoke"].includes(a.op))
      throw Error("Unknown action");
    if (a.op !== "invite" && !target) throw Error("Unknown person");
    const status = {
      invite: "approved",
      approve: "approved",
      revoke: "revoked",
      decline: "declined",
    }[a.op];
    if (target) {
      await db.patch(target._id, { status, company, memberType:company === target.company ? target.memberType : undefined, epoch: target.epoch + 1 });
      target = await db.get(target._id);
    } else {
      const id = await db.insert("people", {
        email,
        name: "",
        status,
        company,
        role: "viewer",
        epoch: 1,
        logins: 0,
      });
      target = await db.get(id);
    }
    if (a.op === "invite") await setCode(db, target._id, i.codeDigest);
    if (status !== "approved") {
      const code = await by(db, "loginCodes", "person", target._id);
      if (code) await db.delete(code._id);
    }
    await log(db, p._id, a.op, email);
    return true;
  },
});


