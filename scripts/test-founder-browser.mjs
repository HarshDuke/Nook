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
    const ops=[];
    await page.route('**/*',async route=>{
      const req=route.request();
      const url=new URL(req.url());
      if (![app,internal].includes(url.origin)) return route.abort();
      if(url.pathname.startsWith('/api/')){
        const op=url.pathname.split('/').pop();
        ops.push(op);
        const payload=req.postDataJSON();
        if (op==='saveAccount') Object.assign(fixture.companyProfiles.find(p=>p.name===payload.name),{status:payload.status,accountType:payload.accountType});
        if (op==='saveUser') fixture.people[0].company=payload.company;
        const data={issueCode:{code:"test-code-"+ops.filter(x=>x==="issueCode").length},saveAccount:true,saveUser:true,me:authenticated?{admin:url.origin===internal,name:'Sample owner',email:'owner@example.org',status:'approved',linked:true,accountType:'Site'}:null,dashboard:fixture,activityPage:{page:[],isDone:true},preview:{member:true,company:'Sky Harbour',reports:sample.reports,submissions:[]}}[op];
        return route.fulfill({status:data?200:403,contentType:'application/json',body:JSON.stringify(data||{})});
      }
      const res=await worker.fetch(new Request(url),env);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    await page.goto(internal+'/portal');
    const menu=page.getByRole('combobox',{name:'Internal management section'});
    await page.getByRole('heading',{name:'Accounts',exact:true}).waitFor();
    assert.equal(await menu.inputValue(),'accounts');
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
    const siteName = page.getByLabel('Site name',{exact:true});
    assert.ok(await siteName.evaluate(field => field === document.activeElement));
    await siteName.fill('Test warehouse');
    await page.getByLabel('Location',{exact:true}).fill('Boston, MA');
    await page.getByRole('button',{name:/Review site details/}).click();
    await page.getByRole('button',{name:/Continue to full assessment/}).click();
    assert.equal(await page.getByLabel('Address or coordinates').inputValue(),'Boston, MA');
    assert.ok(await page.getByRole('button',{name:'Submit site',exact:true}).isDisabled());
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
    await page.getByLabel('Site name',{exact:true}).fill('Harbor Cold Storage');
    await page.getByLabel('Location',{exact:true}).fill('Boston, MA');
    await page.getByLabel('Site type',{exact:true}).selectOption('Cold storage');
    await page.getByLabel('Electric utility',{exact:true}).fill('Example utility');
    await page.getByLabel('Connection size, if known').fill('10 MW');
    await page.getByRole('button',{name:/Review site details/}).click();
    await page.getByRole('button',{name:/Continue to full assessment/}).click();
    await page.locator('#site-form').waitFor();
    assert.equal(await page.locator('#siteName').inputValue(),'Harbor Cold Storage');
    assert.equal(await page.locator('#siteType').inputValue(),'Warehouse / logistics');
    assert.match(await page.locator('#details').inputValue(),/Example utility/);
    assert.match(await page.locator('#details').inputValue(),/10 MW/);
    await page.goto(internal+'/portal');
    await page.getByRole('button',{name:'Continue with Google'}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
}


