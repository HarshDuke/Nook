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
  if (!r.ok) throw Object.assign(Error(data.error || "Please try again."), {status:r.status});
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
function google(label = "Continue with Google", linkInvite = false) {
  return button(label, () => location.assign(apiPath + "google" + (linkInvite ? "?intent=link" : "")));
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
    if (key === "email" || key === "address" && title === "Additional sign-in email") input.type = "email";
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
function login(me) {
  const p = el("section", null, "panel login-panel");
  root.replaceChildren(p);
  const params = new URLSearchParams(location.search);
  const linkInvite = !internalConsole && me?.linked === false;
  p.append(el("h1", internalConsole ? "Nook internal" : params.has("request") ? "Request access" : "Log in to Nook"));
  if (linkInvite) p.append(el("p", "Connect the Google email on your invitation."));
  p.append(google(linkInvite ? "Connect invited Google account" : "Continue with Google", linkInvite));
  if (params.get("error") === "google") {
    const reasons = {
      expired: "This sign-in expired or a newer attempt was started. Choose Google again in this tab.",
      cancelled: "Google sign-in was cancelled. You can try again.",
      incomplete: "Google did not return a completed sign-in. Please try again.",
      provider: "The Google sign-in service could not finish this attempt. Please try again.",
      service: "Nook could not finish opening your account. Please try again.",
      unverified: "Choose a Google account with a verified email address.",
      invited_account: "Choose the Google email on your invitation, or sign out to use another account.",
      invite_expired: "Your invitation session expired. Start again with your invitation.",
      account_unavailable: internalConsole ? "Use an approved founder Google account." : "This account cannot open the customer portal. Contact Nook if you expected access.",
    };
    message(p, Object.hasOwn(reasons, params.get("reason")) ? reasons[params.get("reason")] : "Google sign-in did not finish. Please try again.");
  }
  if (!internalConsole) {
    form(p, [["code", "Personal login code", true]], "Use code", async data => {
      await api("code", data);
      location.assign("/portal");
    });
  }
  if (me?.linked) {
    const resume = el("a", "Continue as " + (me.email || me.name));
    resume.href = "/portal";
    p.append(resume);
  } else if (linkInvite) p.append(logout("/login"));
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
  };
}
function owners(panel, options) {
  panel.className = "limestone-guide";
  panel.append(document.querySelector("#owner-guide").content.cloneNode(true));
  const comparison = panel.querySelector("#owner-sim");
  const copy = {
    caption: ["Existing industrial site", "Existing site + Nook modules"],
    cash: ["—", "$ → $$"],
    income: ["No Nook hosting revenue.", "More usable power can mean more hosting income."],
    note: ["The space above the site load is spare capacity on the existing connection.",
      "At the brief peak, compute can turn down. A charged battery can cover the spike and support the extra band, within its power and runtime limits."],
    graphTitle: ["Site load alone below a 10 MW grid connection",
      "Example site load with Nook capacity bands below a 10 MW grid limit"],
  };
  const switches = comparison.querySelectorAll("[data-mode]");
  for (const control of switches) {
    control.onclick = () => {
      const enabled = control.dataset.mode === "on";
      comparison.classList.toggle("so-off", !enabled);
      for (const option of switches) option.setAttribute("aria-pressed", String(option === control));
      for (const key of comparison.querySelectorAll("[data-key]")) key.hidden = !enabled;
      for (const [id, states] of Object.entries(copy)) {
        comparison.querySelector("#owner-" + id).textContent = states[Number(enabled)];
      }
      comparison.querySelector(".so-campus").setAttribute("aria-label", copy.caption[Number(enabled)]);
    };
  }

  wireAssessment(panel, options);

}

function wireAssessment(panel,{preview,member,submissions}) {
  const section=panel.querySelector("#owner-assess");
  const fields=section.querySelector("form");
  const pages=[...fields.querySelectorAll("[data-assessment-step]")];
  const tabs=[...section.querySelectorAll("[data-go]")];
  const next=fields.querySelector("#assessment-next"), back=fields.querySelector("#assessment-back");
  const status=fields.querySelector("[data-status]");
  const statusText=preview ? "Founder preview. Submissions are disabled." : "";
  let step=0, busy=false, requestId=crypto.randomUUID();
  for(const group of fields.querySelectorAll("[data-other-for]")){
    const select=fields.elements[group.dataset.otherFor];
    const input=group.querySelector("input");
    function sync(){
      const active=select.value==="Other";
      group.hidden=!active;
      input.disabled=!active;
      input.required=active;
    }
    select.addEventListener("change",sync);
    sync();
  }
  function review() {
    const area=fields.querySelector("#assessment-review");
    area.replaceChildren();
    const f=fields.elements;
    if(f.capacity.value && f.unit.value && f.peak.value && (f.growth.value==="None planned" || (f.growth.value==="Expansion planned" && f.extra.value))){
      const capacity=f.capacity.valueAsNumber*(f.unit.value==="MW"?1000:1);
      const gap=capacity-f.peak.valueAsNumber-(f.growth.value==="Expansion planned"?f.extra.valueAsNumber:0);
      area.append(el("h3",(Math.abs(gap)/1000).toFixed(2)+" MW "+(gap<0?"above the connection limit":"estimated headroom at peak")),
        el("p","Based on your reported peak and planned load, before reserve and data center overhead."));
    }
    const missing=[];
    if(!f.capacity.value || !f.unit.value || !f.proof.files.length) missing.push("Utility limit and supporting document");
    if(!f.interval.files.length) missing.push("A full year of interval readings for battery sizing");
    if(!f.growth.value || f.growth.value==="Unknown" || (f.growth.value==="Expansion planned" && !f.extra.value)) missing.push("Planned additions to peak demand");
    if(!f.space.value || !f.meters.value) missing.push("Available space and meter coverage");
    if(!f.isp.value || !f.fiber.value || f.fiber.value==="Unknown") missing.push("Fiber service and provider");
    if(!f.zone.value || f.allowed.value!=="Both permitted") missing.push("Zoning and required approvals");
    if(!f.energyRate.value || !f.demandRate.value) missing.push("Electricity and demand rates for ROI");
    if(missing.length){
      const list=el("ul"); list.append(...missing.map(item=>el("li",item)));
      area.append(el("h3","Items to confirm"),list);
    }
    for(const page of pages.slice(0,5)){
      const details=el("details"), list=el("dl");
      details.append(el("summary",page.querySelector("h2").textContent),list);
      for(const input of page.querySelectorAll("[name]:enabled")){
        const value=input.type==="file"?[...input.files].map(f=>f.name).join(", "):input.value.trim();
        list.append(el("dt",input.labels[0].firstChild.textContent),el("dd",value||"—"));
      }
      area.append(details);
    }
  }
  function show(index,focus=true){
    step=index;
    pages.forEach((p,i)=>{p.hidden=i!==index;});
    tabs.forEach((tab,i)=>i===index?tab.setAttribute("aria-current","step"):tab.removeAttribute("aria-current"));
    fields.querySelectorAll(".as-bar i").forEach((bar,i)=>bar.classList.toggle("on",i<=index));
    back.hidden=step===0;
    next.textContent=step===5?"Submit assessment":step===4?"Review assessment →":"Continue →";
    next.disabled=preview && step===5;
    status.textContent=statusText;
    if(step===5) review();
    if(focus){
      const title=pages[index].querySelector("h2");
      title.tabIndex=-1;
      title.focus();
    }
  }
  for(const action of panel.querySelectorAll("[data-assess]")) action.onclick=()=>{
    section.scrollIntoView({block:"start"});
    section.querySelector("#assessment-heading").focus({preventScroll:true});
  };
  tabs.forEach((tab,i)=>{tab.onclick=()=>{if(!busy) show(i);};});
  back.onclick=()=>show(step-1);
  fields.oninput=()=>{if(!busy) requestId=crypto.randomUUID();};
  async function advance(){
    if(busy || (preview && step===5)) return;
    for(const page of step===5?pages:[pages[step]]){
      for(const input of page.querySelectorAll("input,select,textarea")){
        if(!input.checkValidity()){show(pages.indexOf(page)); input.reportValidity();return;}
      }
    }
    if(step<5){show(step+1);return;}
    const body=new FormData(fields), files=[...body.values()].filter(v=>typeof v!=="string" && v.size);
    if(files.length>24 || files.reduce((sum,f)=>sum+f.size,0)>18*1024*1024){
      status.textContent="Use up to 24 files totaling 18 MB.";return;
    }
    body.set("requestId",requestId);
    busy=true; fields.inert=true; status.textContent="Saving your assessment and files…";
    try {
      const response=await fetch("/api/portal/assessment",{method:"POST",body});
      const result=await response.json();
      if(!response.ok||!result.reference) throw Error(result.error||"Submission failed. Please retry.");
      fields.replaceChildren(el("h2","Assessment received"),el("p","Nook has your site details and files. We’ll use your contact email for follow-up."),
        el("p","Reference "+result.reference));
      for(const tab of tabs) tab.disabled=true;
      fields.tabIndex=-1;
    } catch(error){status.textContent=error.message||"Unable to submit. Your entries are still here.";}
    finally {busy=false;fields.inert=false;if(!fields.contains(next)) fields.focus();}
  }
  next.onclick=advance;
  fields.onsubmit=event=>{event.preventDefault();advance();};
  show(0,false);
  if(member){
    const history=el("details"), list=el("ul");
    history.append(el("summary","Your submissions"),list);
    section.append(history);
    history.ontoggle=async()=>{
      if(!history.open) return;
      try{
        const rows=preview?submissions||[]:await api("mine");
        list.replaceChildren(...rows.map(row=>el("li",row.site+" · "+row.address)));
        if(!rows.length) list.append(el("li","No submissions yet."));
      }catch(error){list.replaceChildren(el("li",error.message));}
    };
  }
}

async function founderAssessments(panel) {
  panel.append(el("h1","Site assessments"));
  const list=el("div"), detail=el("section");
  panel.append(list,detail);
  async function open(id){
    const row=await api("assessmentDetail",{id});
    detail.replaceChildren(el("h2",row.answers.site),el("p","Reference "+row.reference+" · "+row.status+" · "+row.answers.email));
    const raw=el("details"), answers=el("dl");
    raw.append(el("summary","Original answers"),answers);
    for(const [key,value] of Object.entries(row.answers)) if(value) answers.append(el("dt",key),el("dd",value));
    detail.append(raw);
    function download(index,name){
      const link=el("a",name);
      link.href="/api/internal/assessmentDownload?"+new URLSearchParams({id,index});
      const paragraph=el("p");paragraph.append(link);detail.append(paragraph);
    }
    row.files.forEach((file,index)=>download(index,file.kind+" · "+file.name));
    if(row.normalized) download("profile","Download normalized interval data");
    const report=row.report;
    if(report){
      for(const issue of report.gaps) detail.append(el("p",issue));
      if(report.inputs?.headroomKW!=null) detail.append(el("p","Peak headroom · "+Math.round(report.inputs.headroomKW).toLocaleString()+" kW"));
      if(report.scenarios.length){
        detail.append(el("h3","Illustrative project returns"));
        const usd=n=>n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
        table(detail,["Scenario","IT kW","Capital","Annual revenue","Annual cash flow","Annual cash ROI"],report.scenarios.map(s=>[
          s.name,Math.round(s.itKW).toLocaleString(),s.finance?usd(s.finance.investment):"—",s.finance?usd(s.finance.revenue):"—",
          s.finance?usd(s.finance.contribution):"—",s.finance?.cashReturn!=null?(100*s.finance.cashReturn).toFixed(1)+"%":"—"
        ]));
      }
      const inputs=el("details");
      inputs.append(el("summary","Model inputs and assumptions"),el("pre",JSON.stringify({version:report.version,inputs:report.inputs,assumptions:report.assumptions},null,2)));
      detail.append(inputs);
    }
    const settings=el("details"), settingsForm=el("form");
    settings.append(el("summary","Adjust model inputs"),el("p","Use verified values from site documents. Original answers are retained."),settingsForm);
    for(const [key,label] of [["capacityKW","Approved connection (kW)"],["futureKW","Planned coincident load (kW)"],
      ["energyRate","Energy ($/kWh)"],["demandRate","Demand ($/kW/month)"],["gpuHourRate","GPU rental ($/hour)"],["utilizationPct","Billable utilization (%)"]]){
      const wrap=el("label",label), input=el("input"); input.type="number";input.name=key;input.min="0";input.step="any";
      input.value=row.overrides?.[key]??""; input.placeholder="Use submitted value or model default";wrap.append(input);settingsForm.append(wrap);
    }
    const source=el("label","Source or reason"), note=el("input");note.required=true;note.maxLength=500;source.append(note);settingsForm.append(source);
    const save=el("button","Save inputs and recalculate");save.type="submit";settingsForm.append(save);
    settingsForm.onsubmit=async event=>{
      event.preventDefault();save.disabled=true;
      try{
        const overrides=Object.fromEntries([...new FormData(settingsForm)].filter(([,v])=>v!=="").map(([k,v])=>[k,Number(v)]));
        await api("assessmentSettings",{id,revision:row.revision,overrides,note:note.value});await open(id);
      }catch(e){message(settingsForm,e.message);}finally{save.disabled=false;}
    };
    if(row.overrideNote) settings.append(el("p","Last change · "+row.overrideNote));
    detail.append(settings);
    detail.append(button("Refresh results",()=>open(id)),button("Reprocess original data",async()=>{await api("assessmentRetry",{id});await open(id);}));
  }
  let cursor=null;
  async function more(){
    const page=await api("assessmentList",{cursor});
    for(const row of page.page) list.append(button(row.site+" · "+row.reference+" · "+row.status,()=>open(row.id)));
    if(!page.page.length && !cursor) list.append(el("p","No assessments submitted yet."));
    cursor=page.continueCursor;
    loadMore.hidden=page.isDone;
  }
  const loadMore=button("Load more assessments",more);
  panel.insertBefore(loadMore,detail);
  await more();
}

function compute(panel) {
  panel.className = "limestone-guide";
  panel.append(document.querySelector("#compute-guide").content.cloneNode(true));
}

function siteHeading(panel,name,preview) {
  const header=el("div",null,"site-heading");
  const trigger=button("Add sites",()=>openSiteForm(panel,preview));
  trigger.setAttribute("aria-haspopup","dialog");
  header.append(el("h1",name+" sites"),trigger);
  return header;
}
function openSiteForm(panel,preview) {
  const dialog=el("dialog",null,"user-dialog site-dialog");
  dialog.setAttribute("aria-label","Add site");
  const body=el("div",null,"panel");
  const header=el("header");
  const close=button("Close",()=>dialog.close());
  header.append(el("h2","Add site"),close);
  const fields=el("form");
  const controls=el("fieldset");
  for(const [key,label,multiline,limit] of [
    ["site","Site name",false,300],["description","Site description",true,1200],
    ["address","Location / address",false,300],["notes","Anything else we should know? (optional)",true,1200]
  ]) {
    const wrap=el("label",label);
    const input=el(multiline?"textarea":"input");
    input.name=key; input.required=key!=="notes"; input.maxLength=limit;
    wrap.append(input); controls.append(wrap);
  }
  const submit=el("button","Add site");
  submit.type="submit"; controls.append(submit); fields.append(controls);
  if(preview) body.append(el("small","Preview only. Submissions here are not sent."));
  body.prepend(header); body.append(fields); dialog.append(body); panel.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.oncancel=e=>{if(controls.disabled)e.preventDefault()};
  const requestId=crypto.randomUUID();
  fields.onsubmit=async event=>{
    event.preventDefault();
    if(controls.disabled)return;
    const values=Object.fromEntries(new FormData(fields));
    for(const input of controls.querySelectorAll("[required]")){
      if(!input.value.trim()){input.value="";input.reportValidity();return}
    }
    controls.disabled=true; close.disabled=true; submit.textContent="Submitting…";
    try {
      if(!preview) await api("submit",{...values,requestId});
      const done=el("div",null,"site-success");
      done.setAttribute("role","status");
      const tick=el("span","✓");tick.setAttribute("aria-hidden","true");
      done.append(tick,el("h2",preview?"Submission preview":"Site submitted"),
        el("p",preview?"In the customer portal, the Nook team will reach out after submission.":"The Nook team will reach out to you soon."));
      const finish=button("Done",()=>dialog.close());
      body.replaceChildren(done,finish); finish.focus();
    }catch(error){
      controls.disabled=false;close.disabled=false;submit.textContent="Add site";message(body,error.message);
    }
  };
  dialog.showModal();
}
function showSkyCampus(panel,page,name,preview) {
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
  panel.append(siteHeading(panel,name,preview),picker,detail);
  select(selected);
}
async function company(p, name, page, previewRows) {
  if (studySource(name) === "Sky Harbour") {
    const reports=previewRows ?? await api("sites");
    const shared=["Sugar Land Regional Airport","Nashville International Airport"].every(site=>reports.some(r=>r.site===site));
    if (!shared) {
      if(page==="Sites") p.append(siteHeading(p,name,Array.isArray(previewRows)));
      p.append(el("p","The portfolio study has not been shared."));
    } else {
      showSkyCampus(p,page,name,Array.isArray(previewRows));
    }
    return;
  }
  p.append(page === "Sites" ? siteHeading(p,name,Array.isArray(previewRows)) : el("h1","Site studies"));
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
function studySource(name) {
  return name === "Sky Harbour sample" ? "Sky Harbour" : name;
}
function accountDirectory(data) {
  const profiles = new Map((data.companyProfiles || []).map(profile => [profile.name,profile]));
  for (const row of [...data.people,...data.reports]) {
    if (row.company && !profiles.has(row.company)) profiles.set(row.company,{name:row.company,accountType:"General"});
  }
  return [...profiles.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
function selection(values,current) {
  const select = el("select");
  for (const value of values) select.append(new Option(value,value));
  select.value = current;
  return select;
}
async function accounts(panel, selected = "") {
  const data = await api("dashboard");
  const profiles = accountDirectory(data);
  const viewers = data.people.filter(person => person.role === "viewer");
  panel.replaceChildren(el("h1","Accounts"));
  const grid = el("div",null,"review-grid accounts-grid");
  const heading = el("div",null,"review-line review-heading");
  for (const title of ["Account","Type","Status","Members","Shared studies","Portal"]) heading.append(el("strong",title));
  grid.append(heading);
  const detail = el("section",null,"account-detail");
  detail.hidden = true;
  panel.append(grid,detail);
  function open(profile) {
    const {name,accountType,status = "Active"} = profile;
    detail.hidden = false;
    detail.replaceChildren(el("h2",name));
    if (studySource(name) !== name) detail.append(el("p","Sites and shared studies mirror "+studySource(name)+"."));
    const settings = el("div",null,"account-settings");
    const type = selection(["General","Customer","Site"],accountType);
    const stage = selection(["Prospect","Active","On hold","Archived"],status);
    for (const [title,input] of [["Account type",type],["Account status",stage]]) {
      input.setAttribute("aria-label",title);
      const label = el("label",title); label.append(input); settings.append(label);
    }
    settings.append(button("Save account",async()=>{
      await api("saveAccount",{name,accountType:type.value,status:stage.value,previousType:accountType,previousStatus:status});
      await accounts(panel,name);
      const confirmation=el("p","Account saved."); confirmation.setAttribute("role","status");
      panel.querySelector(".account-settings").after(confirmation);
    }));
    detail.append(settings,el("small","Status tracks the relationship. Manage individual access in Users."));
    const members = viewers.filter(p=>p.company===name);
    const reports = data.reports.filter(r=>r.company===studySource(name) && (name===studySource(name) || r.shared));
    const sections = el("div",null,"review-detail");
    for (const [title,entries] of [
      ["Members",members.map(p=>(p.name || p.email)+" · "+p.status)],
      ["Studies",reports.map(r=>r.site+" · "+(r.shared ? "Shared" : "Draft"))],
      ["Site submissions",data.submissions.filter(s=>members.some(p=>p._id===s.person)).map(s=>[s.site,s.address,s.description,s.notes].filter(Boolean).join(" · "))]
    ]) {
      const section=el("section"); section.append(el("h3",title));
      for (const entry of entries.length ? entries : ["None yet"]) section.append(el("p",entry));
      sections.append(section);
    }
    detail.append(sections);
    for (const b of grid.querySelectorAll("button")) b.setAttribute("aria-expanded",String(b.textContent===name));
  }
  for (const profile of profiles) {
    const name=profile.name;
    const row=el("div",null,"review-line");
    const link=el("a","Open portal →","preview-action");
    link.href="/portal?preview="+encodeURIComponent(name);
    link.setAttribute("aria-label","Open "+name+" portal");
    const trigger=button(name,()=>open(profile));
    trigger.setAttribute("aria-expanded","false");
    row.append(trigger,el("span",profile.accountType),el("span",profile.status || "Active"),
      el("span",viewers.filter(p=>p.company===name && p.status==="approved").length),
      el("span",data.reports.filter(r=>r.company===studySource(name) && r.shared).length),link);
    grid.append(row);
  }
  const current=profiles.find(p=>p.name===selected);
  if (current) open(current);
  const add = el("details"); add.append(el("summary","Add account"));
  form(add,[["name","Account name",true],["accountType","Account type",true,["General","Customer","Site"]],
    ["status","Account status",true,["Prospect","Active","On hold","Archived"]]],"Create account",async values=>{
      await api("saveAccount",{...values,create:true}); await accounts(panel,values.name.trim());
  });
  const intake=el("a","Review public site submissions →"); intake.href="/intake";
  const changes=el("a","Review site change requests →"); changes.href="/site-files/change-requests";
  panel.append(add,intake,el("br"),changes);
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
  const profiles = accountDirectory(d);
  const companies = profiles.map(p=>p.name);
  const defaultType = company => profiles.find(p=>p.name===company)?.accountType || "General";
  const typeOf = person => person.isFounder ? "Nook employee" : person.company ? person.memberType || defaultType(person.company) : person.accountType || "General";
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
      ["company", "Account", false, ["",...companies]],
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
      ["Primary login",person.email || "Personal code"],["Role",person.isFounder ? "Founder" : person.role === "admin" ? "Administrator" : "User"],
      ["Status",person.status],["Account",person.company || "—"],["Type",typeOf(person)],["Sign-ins",person.logins],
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
      settings.append(el("small","Link an address this person uses to sign in with Google. Adding it sends no email."));
      form(
        settings,
        [["address", "Additional sign-in email", true]],
        "Add address",
        async ({ address }) => {
          await api("addAlias", { personId: person._id, address });
          await refresh();
        },
      );
      const currentCode = el("output");
      currentCode.setAttribute("aria-live","polite");
      settings.append(
        button("Replace login code", async () => {
          currentCode.textContent = "";
          const { code } = await api("issueCode", { personId: person._id });
          currentCode.textContent = "Current login code · " + code;
        }),
        currentCode,
      );
    }
    if (person.description) row.append(el("p", person.description));
    if (person.role !== "admin") {
      const company = selection(companies,person.company);
      company.prepend(new Option("No account",""));
      company.value = person.company || "";
      const type = selection(["General","Customer","Site"],"General");
      function updateType() {
        const inherited = type.querySelector('option[value=""]');
        if (inherited) inherited.remove();
        if (company.value) {
          type.prepend(new Option("Use account default ("+defaultType(company.value)+")",""));
          type.value = company.value === person.company ? person.memberType || "" : "";
        } else {
          type.value = person.accountType || "General";
        }
      }
      company.onchange = updateType;
      updateType();
      const status = el("select");
      const statuses = new Set([person.status,"approved",...(person.status==="pending"?["declined"]:person.status==="approved"?["revoked"]:[])]);
      for (const value of statuses) status.append(new Option(value[0].toUpperCase()+value.slice(1),value));
      for (const [title,control] of [["Account",company],["Type",type],["Status",status]]) {
        if (title==="Type" && person.isFounder) continue;
        control.setAttribute("aria-label",title);
        const field=el("label",title); field.append(control); row.append(field);
      }
      if (!person.isFounder) row.append(el("small","Type sets this person’s default portal view. Account controls their shared sites and studies."));
      row.append(button("Save changes",async()=>{
        await api("saveUser",{personId:person._id,expectedStatus:person.status,company:company.value,memberType:company.value && !person.isFounder ? type.value : undefined,accountType:company.value ? undefined : type.value,status:status.value});
        dialog.close(); await refresh();
      }));
    }
  }
  // Founder-console identities are retained for authentication and the activity log.
  const searchable = d.people.filter(person=>!person.founderSubject).map(person => ({
    person,
    terms: [person.name,person.email,person.company || "",typeOf(person),person.isFounder ? "Founder" : "",person.status,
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
  let me;
  try { me = await api("me"); } catch (err) {
    // Older deployments returned 403 for a missing session.
    if (![401, 403].includes(err.status)) {
      if (location.pathname === "/login") {
        login();
        message(root.querySelector(".panel"), "Nook could not check your saved session. You can still try signing in.");
      } else {
        root.replaceChildren(el("p", "Nook could not load your account."), button("Retry", () => location.reload()));
      }
      return;
    }
  }
  if (["/login", "/admin-login"].includes(location.pathname)) return login(me);
  if (internalConsole) {
    if (!me?.admin) return login();
    const params = new URLSearchParams(location.search);
    if (!params.has("preview")) return founderHome(me);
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
    note.append(el("span", me.linked ? "Customer workspace access pending" : "Connect your invited Google account to finish setup"), me.linked ? logout() : google("Connect Google", true));
    if (me.linked) form(note, [["note","Company and reason for requesting access",true]], "Save request details", d => api("request",d));
    document.querySelector(".workspace-header").before(note);
  }
  const member = me?.linked && me.status === "approved";
  viewerHome({identity: me, company:member ? me.company : "", member});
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

function accountControls(me, exit) {
  const group = el("div", null, "workspace-account");
  const identity = me?.email || me?.name;
  if (identity) group.append(el("span", identity));
  group.append(exit);
  return group;
}

function viewerHome({company:org, member, previewRows, submissions, identity}) {
  const header = document.querySelector(".workspace-header");
  const nav = el("nav", null, "workspace-nav sage-nav");
  nav.setAttribute("aria-label", "Nook");
  header.append(nav);
  const preview = Array.isArray(previewRows);
  let links;
  function showAssessment() {
    root.querySelector("[data-assess]")?.click();
  }
  const tabs = [
    {key:"what-is-nook",label:"What is Nook", nav, show:p=>overview(p,()=>{links.get("site-owners").click(); showAssessment();})},
    {key:"site-owners",label:"Site Owners", nav, show:p=>owners(p,{preview,member,submissions})},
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
  const initial = tabs.some(t=>t.key===key) ? key : legacy[key] || (orgHash && key===orgHash ? "studies" : "what-is-nook");
  links = navigate(tabs,initial,tab=>{if(member && !preview) api("view",{page:tab.label}).catch(()=>{});});
  const home = links.get("what-is-nook");
  const logo = header.querySelector(".portal-brand");
  logo.href = home.href;
  logo.onclick = event => {
    home.onclick(event);
    if (event.defaultPrevented) window.scrollTo(0, 0);
  };
  if (org) nav.append(nav.querySelector(".sage-group"));
  if (initial==="site-owners" && key==="assess-your-site") showAssessment();
  if (preview && !member) header.append(el("span","Log in","workspace-logout"));
  if (!preview) {
    const action = member ? logout() : el("a","Log in");
    if (!member) action.href="/login";
    action.className="workspace-logout";
    header.append(member ? accountControls(identity, action) : action);
  }
}

async function viewAs(panel) {
  const data = await api("dashboard");
  panel.append(el("h1","View as"),el("p","Open a read-only workspace using your founder login."));
  const profiles = accountDirectory(data);
  const companies = profiles.map(p=>p.name);
  const publicLink = el("a","Public visitor →","preview-row");
  publicLink.href="/portal?preview=&public";
  panel.append(publicLink);
  for (const org of ["",...companies]) {
    const row=el("a",null,"preview-row");
    row.href="/portal?preview="+encodeURIComponent(org);
    row.append(el("strong",org || "General access"),el("span",org ? data.reports.filter(r=>r.company===studySource(org) && r.shared).length+" shared reports" : "Public navigation"),el("span","Open preview →"));
    panel.append(row);
  }
  const select=el("select");
  const label=el("label","Preview a person");
  label.append(select);
  for (const person of data.people.filter(p=>p.role==="viewer")) {
    const option=el("option",[person.name || person.email,person.company || "",person.isFounder ? "Nook employee" : person.memberType || profiles.find(p=>p.name===person.company)?.accountType || person.accountType || "General",person.status].join(" · "));
    option.value=person._id;
    select.append(option);
  }
  if (select.options.length) panel.append(label,button("Open person preview",()=>location.assign("/portal?preview=&person="+encodeURIComponent(select.value))));
}

function founderHome(me) {
  const header=document.querySelector(".workspace-header");
  const menu = el("select", null, "founder-menu");
  menu.setAttribute("aria-label", "Internal management section");
  const sections = new Map([
    ["accounts", ["Accounts", accounts]],
    ["users", ["Users", admin]],
    ["view-as", ["View as", viewAs]],
    ["assessments", ["Site assessments", founderAssessments]],
    ["activity", ["Activity Log", activity]],
  ]);
  for (const [key, [label]] of sections) {
    const option = el("option", label);
    option.value = key;
    menu.append(option);
  }
  const exit = logout("/login");
  exit.className = "workspace-logout";
  header.append(menu, accountControls(me, exit));
  async function render() {
    const key = location.hash.slice(1);
    menu.value = sections.has(key) ? key : "accounts";
    const panel = el("section", null, "panel workspace-page founder-page");
    root.replaceChildren(panel);
    try { await sections.get(menu.value)[1](panel); }
    catch (error) { message(panel, error.message); }
  }
  menu.onchange = () => { location.hash = menu.value; };
  window.addEventListener("hashchange", render);
  render();
}
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
boot().catch(e=>message(root,e.message));


