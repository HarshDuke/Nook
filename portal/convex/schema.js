import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
const str = v.string(),
  num = v.number(),
  maybe = v.optional(str);
export default defineSchema({
  assessments: defineTable({
    requestId:str, reference:maybe, person:v.optional(v.id("people")), answers:v.any(),
    files:v.array(v.object({kind:str,name:str,size:num,blob:v.id("_storage")})),
    status:str, revision:num, overrides:v.optional(v.any()), overrideNote:maybe, report:v.optional(v.any()), profile:v.optional(v.id("_storage"))
  }).index("request",["requestId"]).index("reference",["reference"]),
  companyProfiles: defineTable({ name: str, accountType: str, status: maybe, membershipsInitialized: v.optional(v.boolean()) }).index("name", ["name"]),
  people: defineTable({
    email: maybe,
    name: str,
    founderSubject: maybe,
    subject: maybe,
    status: str,
    company: maybe,
    accountType: maybe,
    memberType: maybe,
    role: str,
    description: maybe,
    logins: num,
    lastLogin: v.optional(num),
    lastActive: v.optional(num),
    epoch: num,
  }).index("email", ["email"]).index("founderSubject", ["founderSubject"]),
  loginCodes: defineTable({ person: v.id("people"), digest: str })
    .index("person", ["person"])
    .index("digest", ["digest"]),
  attempts: defineTable({ bucket: str, minute: num, count: num }).index(
    "bucket",
    ["bucket"],
  ),
  aliases: defineTable({ email: str, person: v.id("people"), subject: maybe })
    .index("email", ["email"])
    .index("person", ["person"]),
  invites: defineTable({
    digest: str,
    person: v.id("people"),
    expires: num,
    used: v.boolean(),
    epoch: num,
  }).index("digest", ["digest"]),
  sessions: defineTable({
    digest: str,
    person: v.id("people"),
    epoch: num,
    expires: num,
    verified: v.boolean(),
    founderEmail: maybe,
    googleEmail: maybe,
  }).index("digest", ["digest"]),
  activity: defineTable({
    person: v.id("people"),
    event: str,
    detail: str,
  }).index("person", ["person"]),
  reports: defineTable({
    company: str,
    site: str,
    version: str,
    summary: str,
    rows: v.array(
      v.object({ scenario: str, it: num, strict: num, battery: num, mwh: num }),
    ),
    shared: v.boolean(),
  }).index("company", ["company"]),
  submissions: defineTable({
    person: v.id("people"),
    site: str,
    address: str,
    description: v.optional(str),
    requestId: v.optional(str),
    hiddenFromSites: v.optional(v.boolean()),
    utility: str,
    connection: str,
    consumption: str,
    future: str,
    internet: str,
    zoning: str,
    notes: str,
  }).index("person", ["person"]).index("personRequest", ["person","requestId"]),
});


