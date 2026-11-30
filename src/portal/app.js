const root = document.querySelector("#workspace");
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const internalConsole = location.origin === "https://internal.nookinfra.com";
const apiPath = internalConsole ? "/api/internal/" : "/api/portal/";
async function api(op, input = {}) {
  const r = await fetch(apiPath + op, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Please try again.");
  return data;
}
function message(parent, text) {
  const old = parent.querySelector(".alert");
  if (old) old.remove();
  parent.append(el("p", text, "alert"));
}
function button(label, action) {
  const b = el("button", label);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await action();
    } catch (e) {
      message(b.closest(".panel") || root, e.message);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function google(label = "Continue with Google") {
  return button(label, () => location.assign(apiPath + "google"));
}
function form(parent, fields, submitLabel, onSubmit) {
  const f = el("form");
  for (const [key, title, required, opts] of fields) {
    const l = el("label", title);
    const input = el(opts ? "select" : "input");
    if (opts)
      for (const value of opts) {
        const o = el("option", value);
        o.value = value;
        input.append(o);
      }
    input.name = key;
    input.required = !!required;
    input.maxLength = key === "notes" ? 2000 : 300;
    if (key === "code") {
      input.type = "password";
      input.autocomplete = "current-password";
    }
    if (key === "email") input.type = "email";
    l.append(input);
    f.append(l);
  }
  const b = el("button", submitLabel);
  f.append(b);
  f.onsubmit = async (e) => {
    e.preventDefault();
    b.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(f)));
    } catch (err) {
      message(parent, err.message);
    } finally {
      b.disabled = false;
    }
  };
  parent.append(f);
  return f;
}
function table(parent, headers, rows) {
  const t = el("table"),
    head = el("tr");
  for (const h of headers) head.append(el("th", h));
  t.append(head);
  for (const values of rows) {
    const tr = el("tr");
    for (const x of values) tr.append(el("td", x ?? "—"));
    t.append(tr);
  }
  parent.append(t);
}
const date = (ts) => (ts ? new Date(ts).toLocaleString() : "—");
const logout = (destination = "/") =>
  button("Log out", async () => {
    await api("logout");
    location.assign(destination);
  });
function login() {
  const p = el("section", null, "panel login-panel");
  root.replaceChildren(p);
  if (internalConsole) {
    p.append(el("h1", "Nook internal"), el("p", "Sign in with your founder Google account."), google());
    if (location.search.includes("error=google")) message(p, "This account could not sign in.");
    return;
  }
  const request = new URLSearchParams(location.search).has("request");
  p.append(
    el("h1", request ? "Request access" : "Log in to Nook"),
    el(
      "p",
      request
        ? "Verify your email with Google to request an invitation."
        : "Sign in with your Google account or your personal login code.",
    ),
    google(),
  );
  if (location.search.includes("error=google"))
    message(
      p,
      "Sign-in could not be completed. Use your invited Google account or contact Nook.",
    );
  form(p, [["code", "Login code", true]], "Use code", async (data) => {
    await api("code", data);
    location.assign("/portal");
  });

}
function textBlock(p, title, body) {
  p.append(el("h3", title), el("p", body));
}
function overview(panel, openAssessment) {
  panel.className = "nook-overview";
  panel.append(document.querySelector("#nook-overview").content.cloneNode(true));
  panel.querySelector("[data-open-assessment]").onclick = (event) => {
    event.preventDefault();
    openAssessment();
    window.scrollTo(0, 0);
  };
}
function owners(panel, openAssessment) {
  panel.className = "owner-guide";
  panel.append(document.querySelector("#owner-guide").content.cloneNode(true));
  for (const action of panel.querySelectorAll("[data-assess]")) action.onclick = openAssessment;
}

function compute(panel) {
  panel.className = "compute-guide";
  panel.append(document.querySelector("#compute-guide").content.cloneNode(true));
}

async function assess(p, preview = false, submissions = []) {
  p.append(el("h1", "Assess Your Site"));
  form(
    p,
    [
      ["site", "Site name", true],
      ["address", "Address or coordinates", true],
      ["utility", "Electric utility"],
      ["connection", "Service capacity, including units"],
      ["consumption", "Peak demand and interval data available"],
      ["future", "Planned new loads"],
      ["internet", "Fiber and internet provider"],
      ["zoning", "Zoning or permitted use"],
      ["notes", "Other site details"],
    ],
    "Submit site",
    async (d) => {
      if (preview) return;
      await api("submit", d);
      p.replaceChildren();
      await assess(p);
      p.prepend(el("p", "Site submitted."));
    },
  );
  if (preview) {
    p.querySelectorAll("input, button, select").forEach(field => field.disabled = true);
  }
  p.append(el("h3", "Your submissions"));
  for (const row of preview ? submissions : await api("mine"))
    p.append(
      el("p", row.site + " · " + row.address + " · " + date(row._creationTime)),
    );
}
function showSkyCampus(panel,page) {
  const options=Array.from(document.querySelector("#sky-campuses").content.querySelectorAll("option"));
  const url=new URL(location.href);
  const selected=options.find(o=>o.value===url.searchParams.get("campus")) || options[0];
  if(page==="Studies"){
    panel.classList.add("study-panel");
    const frame=el("iframe");
    frame.title="Sky Harbour campus study";
    frame.src="/site-files/study.html?campus="+encodeURIComponent(selected.value);
    panel.append(frame);
    return;
  }
  const picker=el("div",null,"campus-picker");
  const detail=el("div",null,"campus-detail");
  function select(option){
    const code=option.value;
    url.searchParams.set("campus",code);
    history.replaceState(null,"",url);
    for(const item of picker.children) item.setAttribute("aria-pressed",String(item.dataset.code===code));
    const photo=el("img");
    photo.src="/nook-studies/campuses/"+code+".jpg";
    photo.alt="Image from Sky Harbour’s "+option.textContent+" campus page";
    const actions=el("div",null,"campus-actions");
    const study=el("a","View Study →");
    const destination=new URL(url);
    destination.hash="studies";
    study.href=destination.href;
    actions.append(el("span","In study"),study);
    detail.replaceChildren(photo,actions);
  }
  for(const option of options){
    const item=button(option.textContent,()=>select(option));
    item.dataset.code=option.value;
    picker.append(item);
  }
  panel.append(el("h1","Sky Harbour sites"),picker,detail);
  select(selected);
}
async function company(p, name, page, previewRows) {
  if (name === "Sky Harbour") {
    const reports=previewRows ?? await api("sites");
    const shared=["Sugar Land Regional Airport","Nashville International Airport"].every(site=>reports.some(r=>r.site===site));
    if (!shared) {
      p.append(el("p","The portfolio study has not been shared."));
    } else {
      showSkyCampus(p,page);
    }
    return;
  }
  p.append(el("h1", page === "Sites" ? name + " sites" : "Site studies"));
  const rows = previewRows ?? await api("sites");
  if (!rows.length) p.append(el("p", "Your shared analyses will appear here."));
  for (const row of rows) {
    p.append(
      button(row.site, async () => {
        const r = previewRows ? row : await api("report", { id: row.id });
        p.replaceChildren(
          el("h1", r.site),
          el("p", r.version),
          el("p", r.summary),
        );
        table(
          p,
          [
            "Scenario",
            "IT MW · 99% days",
            "IT MW · all intervals",
            "Battery MW",
            "Battery MWh",
          ],
          r.rows.map((v) => [
            v.scenario,
            ...[v.it, v.strict, v.battery, v.mwh].map((n) => n.toFixed(2)),
          ]),
        );
        p.append(
          button("Back to sites", async () => {
            p.replaceChildren();
            await company(p, name, page, previewRows);
          }),
        );
      }),
    );
  }
}
async function customers(panel) {
  const data = await api("dashboard");
  panel.append(el("h1", "Customer Review"), el("p", "Review each customer’s access and shared studies."));
  const demoLink = el("a","Open account demo →","preview-action");
  demoLink.href="#account-demo";
  panel.append(demoLink);
  const viewers = data.people.filter(person => person.role === "viewer");
  const companies = [...new Set([...viewers, ...data.reports].map(row => row.company).filter(Boolean))].sort();
  const grid = el("div", null, "review-grid");
  const heading = el("div", null, "review-line review-heading");
  for (const title of ["Customer", "Members", "Shared studies", "Preview"]) heading.append(el("strong", title));
  grid.append(heading);
  panel.append(grid);
  const detail = el("div", null, "review-detail");
  panel.append(detail);
  function selectCompany(name) {
    detail.replaceChildren();
    const members = viewers.filter(p => p.company === name);
    const reports = data.reports.filter(r => r.company === name);
    for (const [title, entries] of [
      ["Studies", reports.map(r => r.site + " · " + (r.shared ? "Shared" : "Draft"))],
      ["Members", members.map(p => (p.name || p.email) + " · " + p.status)],
      ["Site submissions", data.submissions.filter(s => members.some(p => p._id === s.person)).map(s => s.site + " · " + s.address)]
    ]) {
      const section = el("section");
      section.append(el("h3", title));
      for (const item of entries.length ? entries : ["None yet"]) section.append(el("p", item));
      detail.append(section);
    }
    for (const item of grid.querySelectorAll("button")) item.setAttribute("aria-pressed", String(item.textContent === name));
    detail.setAttribute("aria-label", name + " details");
  }
  for (const name of companies) {
    const row = el("div", null, "review-line");
    const preview = el("a", "View as customer →", "preview-action");
    preview.href = "/portal?preview=" + encodeURIComponent(name);
    row.append(button(name, () => selectCompany(name)),
      el("span", viewers.filter(p => p.company === name && p.status === "approved").length),
      el("span", data.reports.filter(r => r.company === name && r.shared).length), preview);
    grid.append(row);
  }
  if (companies.length) selectCompany(companies[0]);
  else grid.append(el("p", "Customers appear here when a member or study is assigned to a company."));
  const intake = el("a", "Review public site submissions →");
  intake.href = "/intake";
  const changes = el("a","Review site change requests →");
  changes.href="/site-files/change-requests";
  panel.append(intake, el("br"), changes);
}
async function admin(p, query = "") {
  const d = await api("dashboard");
  p.replaceChildren(el("h1", "Manage Users"));
  const search = el("input");
  search.type = "search";
  search.value = query;
  search.placeholder = "Search by name, email or company";
  search.setAttribute("aria-label", "Search users");
  search.className = "user-search";
  const refresh = () => admin(p, search.value);
  const companies = [
    "General access",
    ...new Set(d.reports.map((r) => r.company)),
  ];
  const pending = el("section");
  const directory = el("section");
  const invite = el("details");
  invite.append(el("summary","Invite or create a user"));
  pending.append(el("h2","Pending requests"));

  directory.append(el("h2","All users"));
  const pendingList = el("div", null, "user-list");
  const userList = el("div", null, "user-list");
  pending.append(pendingList);
  directory.append(userList);
  const tools = el("div", null, "user-tools");
  tools.append(invite);
  p.append(search, pending, directory, tools);
  form(
    invite,
    [
      ["email", "Invite email", true],
      ["company", "Company name (leave blank for general access)"],
    ],
    "Create invitation",
    async (data) => {
      const { code } = await api("invite", data);
      await refresh();
      p.prepend(el("output", "Login code for " + data.email + " · " + code));
    },
  );
  form(
    invite,
    [["name", "Name for code-only account", true]],
    "Create general-access account",
    async (data) => {
      const { code } = await api("createNamed", data);
      await refresh();
      p.prepend(el("output", data.name + " · " + code));
    },
  );

  function openUser(person) {
    const dialog = el("dialog", null, "user-dialog");
    const row = el("div", null, "panel");
    const name = person.name || person.email;
    dialog.setAttribute("aria-label", name + " account details");
    const heading = el("header");
    const close = el("button","Close");
    close.type = "button";
    close.onclick = () => dialog.close();
    heading.append(el("h2", name), close);
    const facts = el("dl", null, "user-facts");
    for (const [key,value] of [
      ["Primary login",person.email || "Personal code"],["Role",person.role === "admin" ? "Administrator" : "User"],
      ["Status",person.status],["Company",person.company || "General"],["Sign-ins",person.logins],
      ["Last login",date(person.lastLogin)],["Last active",date(person.lastActive)]
    ]) facts.append(el("dt",key),el("dd",value));
    row.append(heading,facts);
    dialog.append(row);
    dialog.onclose = () => dialog.remove();
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    p.append(dialog);
    dialog.showModal();
    if (person.status === "approved" && person.role !== "admin") {
      const settings = el("details");
      settings.append(el("summary", "Sign-in addresses and login code"));
      row.append(settings);
      for (const alias of (d.aliases || []).filter(
        (a) => a.person === person._id,
      )) {
        settings.append(
          el("p", alias.email),
          button("Remove " + alias.email, async () => {
            await api("removeAlias", {
              personId: person._id,
              address: alias.email,
            });
            await refresh();
          }),
        );
      }
      form(
        settings,
        [["address", "Additional Google email", true]],
        "Add address",
        async ({ address }) => {
          await api("addAlias", { personId: person._id, address });
          await refresh();
        },
      );
      settings.append(
        button("Replace login code", async () => {
          const { code } = await api("issueCode", { personId: person._id });
          settings.append(el("output", code));
        }),
      );
    }
    if (person.description) row.append(el("p", person.description));
    if (person.role !== "admin") {
      const select = el("select");
      select.setAttribute("aria-label", "Company access for " + person.email);
      for (const c of new Set([
        ...companies,
        ...(person.company ? [person.company] : []),
      ])) {
        const o = el("option", c);
        o.value = c === "General access" ? "" : c;
        select.append(o);
      }
      select.value = person.company || "";
      const accessLabel = el("label","Company access");
      accessLabel.append(select);
      row.append(accessLabel);
      for (const [op, label] of [
        ["approve", person.status === "approved" ? "Save access" : "Approve"],
        [
          person.status === "pending" ? "decline" : "revoke",
          person.status === "pending" ? "Decline" : "Revoke",
        ],
      ])
        row.append(
          button(label, async () => {
            await api(op, { personId: person._id, company: select.value });
            await refresh();
          }),
        );
    }
  }
  const searchable = d.people.map(person => ({
    person,
    terms: [person.name,person.email,person.company || "General",person.status,
      ...d.aliases.filter(a=>a.person === person._id).map(a=>a.email)].filter(Boolean).join(" ").toLowerCase()
  })).sort((a,b) => (a.person.name || a.person.email || "").localeCompare(b.person.name || b.person.email || ""));
  function listUsers() {
    pendingList.replaceChildren();
    userList.replaceChildren();
    const words = search.value.trim().toLowerCase().split(/\s+/);
    const matches = searchable.filter(entry => words.every(word => entry.terms.includes(word)));
    let number = 0;
    for (const isPending of [true,false]) {
      const list = isPending ? pendingList : userList;
      for (const {person} of matches.filter(({person})=>(person.status === "pending") === isPending)) {
        const item = el("button",null,"user-line");
        item.type = "button";
        item.setAttribute("aria-haspopup","dialog");
        item.onclick = () => openUser(person);
        item.append(el("span",++number,"user-number"),el("strong",person.name || person.email),
          el("span",person.company || "General","user-company"),el("span",person.status,"user-status"),
          el("span",person.logins + " sign-ins","user-logins"),el("span","›","user-chevron"));
        list.append(item);
      }
    }
    pending.hidden = !pendingList.childElementCount;
    if (!userList.childElementCount) userList.append(el("p",matches.length ? "No other users." : "No matching users."));
  }
  search.oninput = listUsers;
  listUsers();
  const merge = el("details");
  merge.append(el("summary","Merge accounts"));
  const accounts = d.people.filter(x=>x.role === "viewer" && ["approved","pending"].includes(x.status));
  function pick(label, eligible) {
    const select = el("select");
    select.append(el("option","Select a user"));
    select.firstChild.value = "";
    for (const person of eligible) {
      const emails = [person.email, ...d.aliases.filter(a=>a.person===person._id).map(a=>a.email)].filter(Boolean);
      const opt = el("option", [person.name, emails.join(", ") || "Code login", person.company || "General", person.status].join(" · "));
      opt.value = person._id;
      select.append(opt);
    }
    const wrapper = el("label",label);
    wrapper.append(select);
    merge.append(wrapper);
    return select;
  }
  const from = pick("Account to merge",accounts);
  const keep = pick("Approved account to keep",accounts.filter(x=>x.status==="approved"));
  merge.append(el("p","The kept account retains its access and login code. Emails, site submissions and activity move to it. The merged account’s code and sessions expire."));
  merge.append(button("Merge accounts",async()=>{
    if (!from.value || !keep.value || from.value===keep.value) throw Error("Select two different accounts.");
    if (!window.confirm("Merge " + from.selectedOptions[0].text + " into " + keep.selectedOptions[0].text + "?")) return;
    await api("mergeUsers",{from:from.value,keep:keep.value});
    await refresh();
  }));
  tools.append(merge);
  p.append(el("h3", "Customer reports"));
  for (const r of d.reports) {
    const row = el("div", null, "record");
    row.append(
      el("span", r.company + " · " + r.site + " · " + r.version + " "),
      button(r.shared ? "Withdraw report" : "Share report", async () => {
        await api("share", { id: r._id, shared: !r.shared });
        await refresh();
      }),
    );
    p.append(row);
  }
}
async function activity(p) {
  const d = await api("dashboard");
  p.append(el("h1","Activity Log"));
  const names = new Map(d.people.map(x=>[x._id,x.name || x.email]));
  const feed = el("div");
  p.append(feed);
  let cursor = null;
  async function more() {
    const page = await api("activityPage",{cursor});
    table(feed,["When","User","Event","Details"],page.page.map(e=>[date(e._creationTime),names.get(e.person)||"Former user",e.event,e.detail]));
    cursor=page.continueCursor;
    if (page.isDone) next.remove();
  }
  const next = button("Load older activity",more);
  p.append(next);
  await more();

}
async function boot() {
  if (["/login", "/admin-login"].includes(location.pathname)) {
    login();
    return;
  }
  let me;
  try { me = await api("me"); } catch {
    if (internalConsole) return login();
  }
  if (internalConsole) {
    if (!me?.admin) return login();
    const params = new URLSearchParams(location.search);
    if (!params.has("preview")) return founderHome();
    const org = params.get("preview");
    const view = await api("preview", {company:org, person:params.get("person"), public:params.has("public")});
    const banner = el("aside", null, "preview-banner");
    const back = el("a", "← Exit preview");
    back.href = "/portal#view-as";
    banner.append(el("strong", "Read-only preview"), el("span", [view.name, view.company || (view.member ? "General access" : "Public visitor"),view.status].filter(Boolean).join(" · ")), back);
    document.querySelector(".workspace-header").before(banner);
    return viewerHome({...view,previewRows:view.reports});
  }
  if (me && (!me.linked || me.status === "pending") && location.pathname !== "/login") {
    const note = el("aside", null, "preview-banner");
    note.append(el("span", me.linked ? "Customer workspace access pending" : "Connect your invited Google account to finish setup"), me.linked ? logout() : google("Connect Google"));
    if (me.linked) form(note, [["note","Company and reason for requesting access",true]], "Save request details", d => api("request",d));
    document.querySelector(".workspace-header").before(note);
  }
  const member = me?.linked && me.status === "approved";
  viewerHome({company:member ? me.company : "", member});
}

function navigate(tabs, initial, current, parent = root) {
  const links = new Map();
  const activate = async key => {
    const tab = tabs.find(t => t.key === key);
    if (!tab) return;
    for (const [id, link] of links) {
      if (id === key) link.setAttribute("aria-current","page");
      else link.removeAttribute("aria-current");
    }
    const panel = el("section", null, "panel workspace-page");
    parent.replaceChildren(panel);
    try { await tab.show(panel); current?.(tab); }
    catch (error) { message(panel, error.message); }
  };
  for (const tab of tabs) {
    const link = el("a", tab.label);
    link.href = "#" + tab.key;
    link.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.hash !== link.hash) history.pushState(null,"",link.hash);
      activate(tab.key);
    };
    tab.nav.append(link);
    links.set(tab.key,link);
  }
  window.addEventListener("popstate", () => activate(links.has(location.hash.slice(1)) ? location.hash.slice(1) : initial));
  activate(initial);
  return links;
}

function viewerHome({company:org, member, previewRows, submissions}) {
  const header = document.querySelector(".workspace-header");
  const nav = el("nav", null, "workspace-nav sage-nav");
  nav.setAttribute("aria-label", "Nook");
  header.append(nav);
  const preview = Array.isArray(previewRows);
  let links;
  function showAssessment() {
    if (!member && !preview) return location.assign("/submit-site");
    const panel = el("section",null,"panel workspace-page");
    root.replaceChildren(panel);
    if (!member && preview) {
      panel.append(document.querySelector("#public-intake-preview").content.cloneNode(true));
      for (const field of panel.querySelectorAll("input, select, textarea, button")) field.disabled = true;
      panel.querySelector("form").onsubmit = event => event.preventDefault();
      return;
    }
    assess(panel,preview,submissions).catch(e=>message(panel,e.message));
    window.scrollTo(0,0);
  }
  const tabs = [
    {key:"what-is-nook",label:"What is Nook", nav, show:p=>overview(p,()=>{links.get("site-owners").click(); showAssessment();})},
    {key:"site-owners",label:"Site Owners", nav, show:p=>owners(p,showAssessment)},
    {key:"want-compute",label:"Want compute?",nav,show:compute},
  ];
  if (org) {
    const group = el("span",null,"sage-group");
    group.setAttribute("role","group");
    group.setAttribute("aria-label",org + " workspace");
    group.append(el("strong",org));
    nav.append(group);
    for (const label of ["Sites","Studies"]) tabs.push({key:label.toLowerCase(),label,nav:group,show:p=>company(p,org,label,previewRows)});
  }
  const key = location.hash.slice(1);
  const legacy = {"for-site-owners":"site-owners","assess-your-site":"site-owners","need-compute":"want-compute"};
  const orgHash = org && org.toLowerCase().replace(/[^a-z0-9]+/g,"-");
  const initial = tabs.some(t=>t.key===key) ? key : legacy[key] || (orgHash && key===orgHash ? "studies" : org ? "sites" : "what-is-nook");
  links = navigate(tabs,initial,tab=>{if(member && !preview) api("view",{page:tab.label}).catch(()=>{});});
  if (org) nav.append(nav.querySelector(".sage-group"));
  if (initial==="site-owners" && key==="assess-your-site") showAssessment();
  if (preview && !member) header.append(el("span","Log in","workspace-logout"));
  if (!preview) {
    const action = member ? logout() : el("a","Log in");
    if (!member) action.href="/login";
    action.className="workspace-logout";
    header.append(action);
  }
}

async function viewAs(panel) {
  const data = await api("dashboard");
  panel.append(el("h1","View as"),el("p","Open a read-only workspace using your founder login."));
  const companies = [...new Set([...data.people,...data.reports].map(r=>r.company).filter(Boolean))].sort();
  const publicLink = el("a","Public visitor →","preview-row");
  publicLink.href="/portal?preview=&public";
  panel.append(publicLink);
  for (const org of ["",...companies]) {
    const row=el("a",null,"preview-row");
    row.href="/portal?preview="+encodeURIComponent(org);
    row.append(el("strong",org || "General access"),el("span",org ? data.reports.filter(r=>r.company===org && r.shared).length+" shared reports" : "Public navigation"),el("span","Open preview →"));
    panel.append(row);
  }
  const select=el("select");
  const label=el("label","Preview a person");
  label.append(select);
  for (const person of data.people.filter(p=>p.role==="viewer")) {
    const option=el("option",[person.name || person.email,person.company || "General",person.status].join(" · "));
    option.value=person._id;
    select.append(option);
  }
  if (select.options.length) panel.append(label,button("Open person preview",()=>location.assign("/portal?preview=&person="+encodeURIComponent(select.value))));
}

function accountDemo(panel) {
  const shadow = panel.attachShadow({mode:"open"});
  shadow.innerHTML = "<style>\n*{box-sizing:border-box}:host{display:block;margin:0;color:#183d31;background:#f8f8f2;font:15px/1.5 system-ui,sans-serif}header,main,.toolbar{padding-inline:clamp(16px,5vw,78px)}header,.toolbar,.line,.tabs,.actions{display:flex;align-items:center;gap:16px;flex-wrap:wrap}header{min-height:72px;background:#fffef8;border-bottom:1px solid #d8dfd3}.logo{font:bold 43px Georgia;letter-spacing:-3px}.logo i{color:#799a52;font:16px Arial}.toolbar{background:#e9eddf;padding-block:9px;font-size:13px}.toolbar strong{margin-right:auto}.toolbar button{padding:4px 10px;font-size:13px}main{max-width:1280px;margin:36px auto}h1,h2{font-family:Georgia,serif;font-weight:normal;margin:0}h1{font-size:clamp(34px,4vw,54px);line-height:1.15}h2{font-size:26px}p{color:#52675c}.sub{display:block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin-bottom:6px}.split{display:grid;grid-template-columns:minmax(180px,.7fr) minmax(0,2.4fr);gap:32px}.pane{min-width:0}.sidebar{border-right:1px solid #d6dfd1;padding-right:20px}.sidebar button{width:100%;text-align:left;margin:4px 0}.sidebar .chosen,.sage{background:#e1e9d7}.card{background:#fffef9;border:1px solid #d9e0d2;border-radius:10px;padding:22px;margin-top:16px}.line{justify-content:space-between}.actions{margin-top:16px}button,select,input,textarea{font:inherit;color:inherit}button,select{cursor:pointer}button{border:1px solid #bdc9b8;border-radius:6px;padding:8px 14px;background:#fffef8}button:hover{border-color:#708b66}.primary{background:#224c39;color:white;border-color:#224c39}.plain{background:transparent;border-color:transparent}.fields{display:grid;grid-template-columns:1fr 1fr;gap:14px}label{display:grid;font-size:13px;font-weight:600;gap:5px;margin:12px 0}input,select,textarea{width:100%;background:white;border:1px solid #bdcaba;border-radius:5px;padding:9px}textarea{min-height:85px}.tabs{gap:18px}.tabs button{padding:6px 0;border-radius:0}.tabs .chosen{border-bottom:2px solid #719656}.tag{border-radius:5px;background:#edf0e6;padding:3px 8px;font-size:12px}.account{min-width:150px}.muted{color:#5b7263}.msg{margin-left:auto}dialog{width:min(460px,92vw);border:1px solid #b9c7b4;border-radius:10px;color:inherit;padding:24px}dialog::backdrop{background:#17382d55}@media(max-width:720px){.split{grid-template-columns:1fr;gap:15px}.sidebar{border:0;display:flex;gap:5px;overflow:auto;padding:0}.sidebar button{width:auto;flex:none}.fields{grid-template-columns:1fr}.card{padding:15px}}\nmain{margin:20px 0;padding-inline:0}.toolbar{padding:8px 12px;border-radius:6px}.demo-item{display:flex;width:100%;align-items:center;justify-content:space-between;margin:10px 0;padding:18px 20px;text-align:left}.demo-item span{color:#59725f;font-size:13px}</style><div id=\"demo-surface\"><div class=\"toolbar\"><strong>Account demo · Sample data</strong><button id=\"reset\">Reset demo</button></div><main id=\"main\"></main><dialog id=\"dialog\"></dialog></div>";
  const surface = shadow.getElementById("demo-surface");

const $=id=>shadow.getElementById(id),types=['Viewer','Site owner','Customer'];
const fresh=()=>[{name:'Orchard Air',type:'Viewer',sites:[],studies:[]},{name:'Sky Harbour',type:'Site owner',sites:[{site:'Sugar Land',location:'Sugar Land, TX',utility:'Example utility',capacity:'To confirm',fiber:'',zoning:'',note:''}],studies:[{site:0,title:'Sugar Land · Initial assessment',summary:'Confirm available power and fiber before detailed sizing.',shared:true}]}];
let db=fresh(),idx=0,side='directory',tab='Home',editing=null;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(name,action,cls='',val='')=>'<button type="button" class="'+cls+'" data-act="'+action+'" data-val="'+esc(val)+'">'+esc(name)+'</button>';
const input=(name,label,value='',required=false)=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+(required?'required':'')+'></label>';
function modal(title,body){$('dialog').innerHTML='<h2>'+title+'</h2>'+body;$('dialog').showModal()}
function form(kind,content,save){return '<form data-kind="'+kind+'">'+content+'<div class="actions"><button class="primary">'+save+'</button>'+btn('Cancel','cancel')+'</div></form>'}
function listStudies(a,owner){const rows=a.studies.map((s,i)=>({s,i})).filter(({s})=>owner||s.shared);return rows.length?rows.map(({s,i})=>'<article class="card"><div class="line"><h2>'+esc(s.title)+'</h2><span class="tag">'+(s.shared?'Shared':'Draft')+'</span></div><p>'+esc(s.summary)+'</p>'+(owner?btn(s.shared?'Withdraw study':'Share study','share',s.shared?'':'primary',i):'')+'</article>').join(''):'<p>No studies shared yet.</p>'}
function siteForm(){const fields=input('site','Site name','',true)+input('location','Address or city','',true)+input('utility','Electric utility')+input('capacity','Connection capacity (include units)')+input('fiber','Fiber provider')+input('zoning','Current zoning');return '<form class="card" data-kind="site"><h2>Tell us about your site</h2><p>Start with the name and location. Add power and network details if you have them.</p><div class="fields">'+fields+'</div><label>Notes or reference to information collected elsewhere<textarea name="note"></textarea></label><button class="primary">Submit site</button></form>'}
function draw(){const a=db[idx],owner=side==='founder';if(side==='directory'){
 $('main').innerHTML='<div class="line"><h1>Accounts</h1>'+btn('+ New account','add')+'</div>'+db.map((x,i)=>'<button type="button" class="demo-item" data-act="pick" data-val="'+i+'"><strong>'+esc(x.name)+'</strong><span>'+esc(x.type)+' &nbsp; →</span></button>').join('');
 return;
}
if(owner){
 const rows=a.sites.map((s,i)=>'<div class="card"><div class="line"><strong>'+esc(s.site)+'</strong>'+btn('Draft study','draft','',i)+'</div><p>'+[s.location,s.utility,s.capacity,s.fiber,s.zoning,s.note].filter(Boolean).map(esc).join(' · ')+'</p></div>').join('');
 $('main').innerHTML=btn('← All accounts','directory','plain')+'<div class="split"><aside class="sidebar"><h2>Accounts</h2>'+db.map((x,i)=>btn(x.name,'pick',idx===i?'chosen':'plain',i)).join('')+btn('+ New account','add')+'</aside><div class="pane"><span class="sub">Founder view</span><div class="line"><h1>'+esc(a.name)+'</h1>'+btn('Preview portal →','preview','primary')+'</div><div class="card"><label class="account">Account type<select id="type">'+types.map(t=>'<option '+(t===a.type?'selected':'')+'>'+t+'</option>').join('')+'</select></label><p>'+({'Viewer':'General Nook pages only.','Site owner':'This portal opens site intake and can show shared studies.','Customer':'This portal opens a compute requirements brief.'}[a.type])+'</p></div><div class="line" style="margin-top:22px"><h2>Sites</h2>'+btn('+ Add site','outside')+'</div>'+ (rows||'<p>No sites yet. Collect details in the portal or add a site from an existing conversation.</p>')+'<h2 style="margin-top:22px">Studies</h2>'+listStudies(a,true)+(a.brief?'<div class="card"><h2>Compute brief</h2><p>'+esc(a.brief)+'</p></div>':'')+'</div></div>';return}
 const pages=a.type==='Viewer'?['Home']:a.type==='Site owner'?['Sites','Studies']:['Requirements','Studies'];
 if(!pages.includes(tab))tab=pages[0];
 let body='';
 if(tab==='Home')body='<div class="card"><h2>What is Nook</h2><p>Nook builds modular data centers at sites with available power.</p></div>';
 if(tab==='Sites')body=a.sites.map(s=>'<div class="card"><strong>'+esc(s.site)+'</strong><p>'+esc(s.location)+'</p></div>').join('')+siteForm();
 if(tab==='Studies')body=listStudies(a,false);
 if(tab==='Requirements')body='<form class="card" data-kind="brief"><h2>Your compute requirements</h2><label>Capacity, preferred location and timing<textarea required name="brief">'+esc(a.brief)+'</textarea></label><button class="primary">Save brief</button></form>';
 $('main').innerHTML='<div class="line"><div><span class="sub">Portal preview · '+esc(a.type)+'</span><h1>'+esc(a.name)+'</h1></div>'+btn('← Back to Customer Review','exit')+'</div><nav class="tabs">'+pages.map(p=>btn(p,'tab','plain '+(tab===p?'chosen':''),p)).join('')+'</nav>'+body;
}
surface.onchange=e=>{if(e.target.id==='type'){db[idx].type=e.target.value;draw()}};
surface.onclick=e=>{const b=e.target.closest('[data-act]');if(!b)return;const a=db[idx],k=b.dataset.act,v=b.dataset.val;
 if(k==='directory')side='directory';if(k==='pick'){idx=+v;side='founder';}if(k==='preview'){side='portal';tab=''}if(k==='exit')side='founder';if(k==='tab')tab=v;
 if(k==='add'){modal('New account',form('account',input('name','Company or account name','',true)+'<label>Account type<select name="type">'+types.map(t=>'<option>'+t+'</option>').join('')+'</select></label>','Create account'));return}
 if(k==='outside'){modal('Add site',form('external',input('site','Site name','',true)+input('location','Location','',true)+input('note','Source or notes'),'Save site'));return}
 if(k==='draft'){editing=+v;modal('Draft study',form('study',input('title','Study title',a.sites[editing].site+' · Capacity study',true)+'<label>Findings or summary from your study<textarea required name="summary"></textarea></label>','Save draft'));return}
 if(k==='share')a.studies[+v].shared=!a.studies[+v].shared;
 if(k==='cancel')$('dialog').close();draw()};
surface.onsubmit=e=>{e.preventDefault();const f=e.target,o=Object.fromEntries(new FormData(f)),a=db[idx];switch(f.dataset.kind){case 'account':db.push({name:o.name,type:o.type,sites:[],studies:[]});idx=db.length-1;side='founder';break;case 'external':case 'site':a.sites.push(o);break;case 'study':a.studies.push({...o,site:editing,shared:false});break;case 'brief':a.brief=o.brief;break}if($('dialog').open)$('dialog').close();draw()};
$('reset').onclick=()=>{db=fresh();idx=0;side='directory';tab='Home';draw()};draw();

}

function founderHome() {
  const header=document.querySelector(".workspace-header");
  const menu = el("select", null, "founder-menu");
  menu.setAttribute("aria-label", "Internal management section");
  const sections = new Map([
    ["customers", ["Customer Review", customers]],
    ["account-demo", ["Account demo", accountDemo]],
    ["users", ["Manage Users", admin]],
    ["view-as", ["View as", viewAs]],
    ["activity", ["Activity Log", activity]],
  ]);
  for (const [key, [label]] of sections) {
    const option = el("option", label);
    option.value = key;
    menu.append(option);
  }
  const exit = logout("/login");
  exit.className = "workspace-logout";
  header.append(menu, exit);
  async function render() {
    const key = location.hash.slice(1);
    menu.value = sections.has(key) ? key : "customers";
    const panel = el("section", null, "panel workspace-page founder-page");
    root.replaceChildren(panel);
    try { await sections.get(menu.value)[1](panel); }
    catch (error) { message(panel, error.message); }
  }
  menu.onchange = () => { location.hash = menu.value; };
  window.addEventListener("hashchange", render);
  render();
}
boot().catch(e=>message(root,e.message));
