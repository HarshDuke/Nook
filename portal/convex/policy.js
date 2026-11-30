// Only internal functions call these helpers. Email comes from a verified WorkOS exchange.
export const emailKey = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();
// Only the WorkOS Google callback can issue a founder session.
export const founderEmails = new Set(["hvsanghi@gmail.com", "harshdubey@gmail.com"]);
export const canManage = (person, session) =>
  person.status === "approved" && person.role === "admin" && session.verified &&
  Boolean(person.founderSubject) && founderEmails.has(session.founderEmail);
export const validSession = (session, person, now) =>
  Boolean(
    session &&
    person &&
    session.expires > now &&
    (person.role !== "admin" || canManage(person, session)) &&
    session.epoch === person.epoch &&
    !["revoked", "declined"].includes(person.status),
  );
export const original = "Sky Harbour";
export const mirror = "Sky Harbour sample";
export const previousMirrorName = "Sky Harbour Copy";
export const accountName = company => company === previousMirrorName ? mirror : company;
export const studySource = company => accountName(company) === mirror ? original : company;
export const canReadReport = (person, session, report) =>
  Boolean(
    person.status === "approved" &&
    session.verified &&
    report &&
    report.shared &&
    (canManage(person, session) ||
      (person.company && studySource(person.company) === report.company)),
  );

