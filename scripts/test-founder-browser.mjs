import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import worker from '../dist/server/index.js';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:"chrome"});
const internal = 'https://internal.nookinfra.com';
const app = 'https://app.nookinfra.com';
const env = {PORTAL_ORIGIN:app};
const sample = {
  people:[{_id:'viewer',role:'viewer',status:'approved',name:'Sample owner',company:'Sky Harbour',logins:0},
    {_id:'founder-admin',role:'admin',name:'Test founder',founderSubject:'subject',status:'approved',isFounder:true},
    {_id:'founder-viewer',role:'viewer',name:'Test founder',company:'Sky Harbour',status:'approved',isFounder:true}],
  reports:[{_id:'report',company:'Sky Harbour',shared:true,site:'Sugar Land',rows:[]}],
  companyProfiles:['Sky Harbour','Sky Harbour sample'].map(name=>({name,accountType:'Site',status:'Active'})),
  activity:[],aliases:[],submissions:[]
};
try {
  for (const mobile of [false,true]) {
    const page = await browser.newPage({viewport:{width:mobile?390:1280,height:850}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const fixture=structuredClone(sample);
    let authenticated=true;
    let customerCompany;
    const siteRequests=[];
    const ops=[];
    await page.route('**/*',async route=>{
      const req=route.request();
      const url=new URL(req.url());
      if (![app,internal].includes(url.origin)) return route.abort();
      if(url.pathname.startsWith('/api/')){
        const op=url.pathname.split('/').pop();
        ops.push(op);
        if(op==='assessmentList') return route.fulfill({json:{page:[{id:'screen-1',site:'Test hangar',reference:'KXQHMR',status:'needs review'}],isDone:true}});
        if(op==='assessmentDetail') return route.fulfill({json:{answers:{site:'Test hangar',address:'Boston',email:'example@example.org',capacity:'10',unit:'MW'},
          reference:'KXQHMR',status:'needs review',files:[{kind:'plan',name:'Site plan.pdf'}],screen:{state:'Preliminary power screen',
          capacity:10000,peak:4000,growth:0,headroom:6000,findings:[{level:'Missing',title:'Annual meter data',detail:'Upload a year of readings.'}]}}});
        if(op==='assessment'){
          const body=await new Response(req.postDataBuffer(),{headers:{'content-type':req.headers()['content-type']}}).formData();
          assert.equal(body.get('site'),'Harbor Cold Storage');
          assert.equal(body.get('typeOther'),'Bus depot');
          assert.equal(body.get('interval').name,'meter.csv');
          return route.fulfill({json:{reference:'KXQHMR'}});
        }
        const payload=req.postDataJSON();
        if(op==='sites') return route.fulfill({json:['Sugar Land Regional Airport','Nashville International Airport'].map(site=>({site}))});
        if(op==='mine') return route.fulfill({json:siteRequests});
        if(op==='setSiteRequestVisibility') {
          const request=siteRequests.find(row=>row.requestId===payload.requestId);
          request.hiddenFromSites=payload.hidden;
          return route.fulfill({json:true});
        }
        if(op==='submit') {
          assert.equal(payload.site,'Test site');
          assert.equal(payload.address,'100 Test Road');
          assert.equal(payload.notes,'Test intake note');
          assert.ok(payload.requestId);
          siteRequests.push(payload);
          return route.fulfill({json:true});
        }
        if (op==='saveAccount') Object.assign(fixture.companyProfiles.find(p=>p.name===payload.name),{status:payload.status,accountType:payload.accountType});
        if (op==='saveUser') fixture.people[0].company=payload.company;
        const data={issueCode:{code:"test-code-"+ops.filter(x=>x==="issueCode").length},saveAccount:true,saveUser:true,me:authenticated?{admin:url.origin===internal,name:'Sample owner',email:'owner@example.org',status:'approved',linked:true,accountType:'Site',company:customerCompany}:null,dashboard:fixture,activityPage:{page:[],isDone:true},preview:{member:true,company:'Sky Harbour',reports:sample.reports,submissions:[]}}[op];
        return route.fulfill({status:data?200:403,contentType:'application/json',body:JSON.stringify(data||{})});
      }
      const res=await worker.fetch(new Request(url),env);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    await page.goto(internal+'/portal');
    const menu=page.getByRole('combobox',{name:'Internal management section'});
    await page.getByRole('heading',{name:'Accounts',exact:true}).waitFor();
    assert.equal(await menu.inputValue(),'accounts');
    await menu.selectOption('assessments');
    await page.getByRole('heading',{name:'Preliminary power screen'}).waitFor();
    await page.getByText('6,000 kW',{exact:true}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Load more sites'}).isHidden());
    await page.getByText('Submitted answers',{exact:true}).click();
    assert.ok(await page.getByText('Electric utility name',{exact:true}).count()===0);
    await page.getByText(/Evidence and downloads/).click();
    await page.getByRole('link',{name:'Site plan.pdf'}).waitFor();
    for(const [key,label] of [['users','Users'],['activity','Activity Log'],['view-as','View as'],['accounts','Accounts']]){
      await menu.selectOption(key);
      await page.getByRole('heading',{name:label,exact:true}).waitFor();
    }
    await menu.selectOption('users');
    await page.getByRole('heading',{name:'Users',exact:true}).waitFor();
    for(const name of ['Name','Company','Type','Status']) await page.getByRole('columnheader',{name,exact:true}).waitFor();
    const founder=page.getByRole('row').filter({hasText:'Test founder'});
    assert.equal(await founder.count(),1);
    await founder.getByText('Nook employee',{exact:true}).waitFor();
    await founder.getByRole('button').click();
    await page.getByRole('dialog').getByText('Founder',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Close',exact:true}).click();
    await page.getByRole('button',{name:'Sample owner',exact:true}).click();
    await page.getByRole('dialog').getByLabel('Type',{exact:true}).waitFor();
    const dialog=page.getByRole('dialog');
    await dialog.getByText('Sign-in addresses and login code',{exact:true}).click();
    for (const n of [1,2]) {
      await dialog.getByRole('button',{name:'Replace login code'}).click();
      await dialog.getByText('Current login code · test-code-'+n,{exact:true}).waitFor();
    }
    assert.equal(await dialog.locator('output').count(),1);
    const type=dialog.getByLabel('Type',{exact:true});
    assert.equal(await type.inputValue(),'');
    await type.selectOption('Customer');
    const account=dialog.getByLabel('Account',{exact:true});
    await account.selectOption('Sky Harbour sample');
    await page.getByRole('button',{name:'Save changes',exact:true}).click();
    await page.getByRole('cell',{name:'Sky Harbour sample',exact:true}).waitFor();
    await menu.selectOption('accounts');
    await page.getByRole('button',{name:'Sky Harbour sample',exact:true}).click();
    await page.getByLabel('Account status',{exact:true}).first().selectOption('On hold');
    await page.getByRole('button',{name:'Save account',exact:true}).click();
    await page.getByText('Account saved.',{exact:true}).waitFor();
    assert.equal(fixture.companyProfiles[0].status,'Active');
    assert.equal(fixture.companyProfiles[1].status,'On hold');
    await page.getByRole('link',{name:'Open Sky Harbour portal',exact:true}).click();
    await page.getByText('Read-only preview',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Site Owners',exact:true}).click();
    assert.equal(await page.locator('.site-owner > section').count(),4);
    const without = page.getByRole('button',{name:'Without Nook',exact:true});
    await without.click();
    assert.equal(await without.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('[data-key]:visible').count(),0);
    await page.getByRole('button',{name:'With Nook',exact:true}).click();
    assert.equal(await page.locator('[data-key]:visible').count(),2);
    await page.getByRole('button',{name:/Assess your site/}).first().click();
    assert.ok(await page.locator('#assessment-heading').evaluate(field=>field===document.activeElement));
    await page.getByLabel('Assessment section',{exact:true}).selectOption({label:'Review assessment'});
    assert.ok(await page.getByRole('button',{name:'Submit assessment'}).isDisabled());
    await page.getByRole('link',{name:'Want compute?',exact:true}).click();
    const flexible = page.locator('.compute-benefits details').filter({hasText:'Flexible'});
    await flexible.locator('summary').click();
    assert.ok(await flexible.locator('p').isVisible());
    await page.getByRole('link',{name:/Exit preview/}).click();
    await menu.waitFor();
    assert.equal(await menu.inputValue(),'view-as');
    assert.ok(!ops.some(op=>['submit','share','approve'].includes(op)));
    await page.goto(app+'/login?error=google');
    await page.getByRole('button',{name:'Continue with Google'}).waitFor();
    await page.getByRole('link',{name:'Continue as owner@example.org'}).click();
    await page.getByText('owner@example.org',{exact:true}).waitFor();
    const overview = page.getByRole('link',{name:'What is Nook',exact:true});
    await page.locator('.nook-overview').waitFor();
    assert.equal(await overview.getAttribute('aria-current'),'page');
    await page.getByRole('link',{name:'Site Owners',exact:true}).click();
    await page.locator('.limestone-guide').waitFor();
    await page.getByRole('link',{name:'Nook home',exact:true}).click();
    await page.locator('.nook-overview').waitFor();
    assert.equal(new URL(page.url()).hash,'#what-is-nook');
    assert.equal(await overview.getAttribute('aria-current'),'page');
    authenticated=false;
    await page.goto(app+'/portal');
    await page.getByRole('link',{name:'Want compute?',exact:true}).waitFor();
    assert.equal(await page.getByRole('group',{name:'Sky Harbour workspace'}).count(),0);
    await page.getByRole('link',{name:'Site Owners',exact:true}).click();
    await page.getByRole('button',{name:'Your site',exact:true}).click();
    assert.ok(await page.locator('#assessment-heading').evaluate(field=>field===document.activeElement));
    await page.locator('#assessment-site').fill('Harbor Cold Storage');
    await page.getByRole('button',{name:/Review your site plan/}).click();
    await page.getByRole('button',{name:/Host Nook and earn revenue/}).click();
    await page.getByRole('button',{name:'Return to assessment'}).click();
    assert.equal(await page.locator('#assessment-site').inputValue(),'Harbor Cold Storage');
    const siteType=page.getByLabel('Site type',{exact:true}), other=page.locator('#assessment-type-other');
    await siteType.selectOption('Other');
    assert.ok(await other.isVisible());
    assert.ok(await other.evaluate(input=>!input.checkValidity()));
    await other.fill('Bus depot');
    await siteType.selectOption('Warehouse');
    assert.ok(await other.isDisabled());
    await siteType.selectOption('Other');
    await page.getByLabel('Assessment section',{exact:true}).selectOption({label:'Utility & capacity'});
    assert.equal(await page.getByLabel('Power unit').inputValue(),'MW');
    await page.getByLabel('Assessment section',{exact:true}).selectOption({label:'Site & location'});
    await page.locator('#assessment-address').fill('Boston, MA');
    await page.getByLabel('Assessment section',{exact:true}).selectOption({label:'Usage & expansion'});
    await page.locator('#assessment-interval').setInputFiles({name:'meter.csv',mimeType:'text/csv',buffer:Buffer.from('timestamp,load_kw')});
    await page.getByLabel('Assessment section',{exact:true}).selectOption({label:'Zoning & permissions'});
    await page.locator('#assessment-email').fill('site@example.org');
    await page.locator('#assessment-next').click();
    await page.locator('[name=consent]').check();
    await page.getByRole('button',{name:'Submit assessment'}).click();
    await page.getByText('Assessment received',{exact:true}).waitFor();
    await page.getByText('Reference KXQHMR',{exact:true}).waitFor();
    await page.goto(internal+'/portal');
    await page.getByRole('button',{name:'Continue with Google'}).waitFor();
    authenticated=true;
    customerCompany='Sky Harbour sample';
    await page.goto(app+'/portal');
    const workspace=page.getByRole('group',{name:'Sky Harbour - Sample workspace'});
    const studies=workspace.getByRole('link',{name:'Studies'});
    await page.locator('iframe[title="Sky Harbour campus study"]').waitFor();
    assert.deepEqual(await workspace.getByRole('link').allTextContents(),['Studies','Sites']);
    assert.equal(await studies.getAttribute('aria-current'),'page');
    await workspace.getByRole('link',{name:'Sites',exact:true}).click();
    const sites=page.getByRole('table',{name:'Sky Harbour sites'});
    const complete=sites.getByRole('row',{name:/Miami-Opa locka Executive Airport/});
    await complete.getByText('Study complete',{exact:true}).waitFor();
    assert.match(await complete.getByRole('link').getAttribute('href'),/campus=OPF#studies$/);
    await page.getByRole('button',{name:'Add site',exact:true}).click();
    const add=page.getByRole('dialog',{name:'Add site',exact:true});
    await add.getByLabel('Site name',{exact:true}).fill('Test site');
    await add.getByLabel('Address',{exact:true}).fill('100 Test Road');
    await add.getByLabel('Anything else Nook should know? (optional)',{exact:true}).fill('Test intake note');
    await add.getByRole('button',{name:'Add site',exact:true}).click();
    await add.getByText('The Nook team will get in touch for more details shortly.',{exact:true}).waitFor();
    await add.getByRole('button',{name:'Done',exact:true}).click();
    const requested=sites.getByRole('row',{name:/Test site/});
    await requested.getByText('Study requested',{exact:true}).waitFor();
    await page.reload();
    await requested.getByText('100 Test Road',{exact:true}).waitFor();
    assert.ok(await requested.getByRole('button',{name:/View study/}).isDisabled());
    await requested.getByRole('button',{name:'Hide request for Test site',exact:true}).click();
    await requested.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await requested.waitFor({state:'visible'});
    await requested.getByRole('button',{name:'Hide request for Test site',exact:true}).click();
    await requested.waitFor({state:'hidden'});
    await page.reload();
    await sites.getByText('Study complete',{exact:true}).first().waitFor();
    assert.equal(await requested.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
}


