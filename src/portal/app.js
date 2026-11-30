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
    actions.append(el("span","Status: In study"),study);
    const address=el("address",null,"campus-address");
    address.append(el("strong","Address"),el("div",option.dataset.street),el("div",option.dataset.city));
    detail.replaceChildren(photo,actions,address);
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
  p.replaceChildren(el("h1", "Users"));
  const search = el("input");
  search.type = "search";
  search.value = query;
  search.placeholder = "Search by name, email or company";
  search.setAttribute("aria-label", "Search users");
  search.className = "user-search";
  const refresh = () => admin(p, search.value);
  const profiles = new Map((d.companyProfiles || []).map(c=>[c.name,c.accountType]));
  const companies = [...new Set([...profiles.keys(), ...d.people.map(x=>x.company), ...d.reports.map(x=>x.company)].filter(Boolean))].sort();
  const defaultType = company => profiles.get(company) || (company==="Sky Harbour" ? "Site" : "General");
  const typeOf = person => person.company ? defaultType(person.company) : person.accountType || "General";
  const directory = el("div",null,"users-directory");
  const invite = el("details");
  invite.append(el("summary","Invite or create a user"));
  const tools = el("div", null, "user-tools");
  tools.append(invite);
  p.append(search, directory, tools);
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
      ["Status",person.status],["Company",person.company || "—"],["Type",typeOf(person)],["Sign-ins",person.logins],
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
      const company = el("input");
      const options = el("datalist");
      options.id = "user-company-options";
      company.setAttribute("list",options.id);
      company.maxLength=100;
      company.value=person.company || "";
      for (const value of companies) options.append(new Option(value,value));
      const type = el("select");
      for (const value of ["General","Customer","Site"]) type.append(new Option(value,value));
      type.value=typeOf(person);
      const canonical = () => companies.find(c=>c.toLowerCase()===company.value.trim().toLowerCase()) || company.value.trim();
      company.onchange=()=>{type.value=canonical()?defaultType(canonical()):person.accountType || "General";};
      const status = el("select");
      const statuses = new Set([person.status,"approved",...(person.status==="pending"?["declined"]:person.status==="approved"?["revoked"]:[])]);
      for (const value of statuses) status.append(new Option(value[0].toUpperCase()+value.slice(1),value));
      for (const [title,control] of [["Company",company],["Type",type],["Status",status]]) {
        control.setAttribute("aria-label",title);
        const field=el("label",title); field.append(control); row.append(field);
      }
      row.append(options,el("small","Company type applies to everyone assigned to that company."),button("Save changes",async()=>{
        await api("saveUser",{personId:person._id,expectedStatus:person.status,company:canonical(),accountType:type.value,status:status.value});
        dialog.close(); await refresh();
      }));
    }
  }
  const searchable = d.people.map(person => ({
    person,
    terms: [person.name,person.email,person.company || "",typeOf(person),person.status,
      ...d.aliases.filter(a=>a.person === person._id).map(a=>a.email)].filter(Boolean).join(" ").toLowerCase()
  })).sort((a,b) => (a.person.name || a.person.email || "").localeCompare(b.person.name || b.person.email || ""));
  function listUsers() {
    directory.replaceChildren();
    const grid = el("table");
    const head=grid.createTHead().insertRow();
    for(const title of ["Name","Company","Type","Status"]) { const th=el("th",title); th.scope="col"; th.setAttribute("role","columnheader"); th.setAttribute("aria-label",title); head.append(th); }
    const body=grid.createTBody();
    const words=search.value.trim().toLowerCase().split(/\s+/);
    const matches=searchable.filter(x=>words.every(w=>x.terms.includes(w))).sort((a,b)=>Number(b.person.status==="pending")-Number(a.person.status==="pending"));
    for (const {person} of matches) {
      const tr=body.insertRow();
      const name=button(person.name || person.email,()=>openUser(person));
      name.setAttribute("aria-haspopup","dialog");
      tr.insertCell().append(name);
      tr.insertCell().textContent=person.company || "—";
      tr.insertCell().textContent=typeOf(person);
      const cell=tr.insertCell();
      cell.append(el("span",person.status,"user-status"));
      if(person.status==="pending" && person.role==="viewer") {
        for(const [op,label] of [["approve","Approve"],["decline","Decline"]]) cell.append(button(label,async()=>{
          await api(op,{personId:person._id,company:person.company || "",expectedStatus:"pending"});
          await refresh();
        }));
      }
      tr.onclick=e=>{if(!e.target.closest("button")) openUser(person);};
    }
    directory.append(grid);
    if (!matches.length) directory.append(el("p","No matching users."));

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
  viewerHome({company:member ? me.company : "", member, accountType:member ? me.accountType : null});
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

function viewerHome({company:org, member, previewRows, submissions, accountType}) {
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
  const initial = tabs.some(t=>t.key===key) ? key : legacy[key] || (orgHash && key===orgHash ? "studies" : accountType==="Site" ? "site-owners" : accountType==="Customer" ? "want-compute" : org ? "sites" : "what-is-nook");
  links = navigate(tabs,initial,tab=>{if(member && !preview) api("view",{page:tab.label}).catch(()=>{});});
  if (org) nav.append(nav.querySelector(".sage-group"));
  if (initial==="site-owners" && (key==="assess-your-site" || (!key && accountType==="Site" && member))) showAssessment();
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
    const option=el("option",[person.name || person.email,person.company || "",typeOf(person),person.status].join(" · "));
    option.value=person._id;
    select.append(option);
  }
  if (select.options.length) panel.append(label,button("Open person preview",()=>location.assign("/portal?preview=&person="+encodeURIComponent(select.value))));
}

function founderHome() {
  const header=document.querySelector(".workspace-header");
  const menu = el("select", null, "founder-menu");
  menu.setAttribute("aria-label", "Internal management section");
  const sections = new Map([
    ["customers", ["Customer Review", customers]],
    ["users", ["Users", admin]],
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

