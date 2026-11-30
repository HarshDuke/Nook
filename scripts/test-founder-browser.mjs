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
  people:[{_id:'viewer',role:'viewer',status:'approved',name:'Sample owner',company:'Sky Harbour',logins:0}],
  reports:[{_id:'report',company:'Sky Harbour',shared:true,site:'Sugar Land',rows:[]}],
  activity:[],aliases:[],submissions:[]
};
try {
  for (const mobile of [false,true]) {
    const page = await browser.newPage({viewport:{width:mobile?390:1280,height:850}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    let authenticated=true;
    const ops=[];
    await page.route('**/*',async route=>{
      const req=route.request();
      const url=new URL(req.url());
      if (![app,internal].includes(url.origin)) return route.abort();
      if(url.pathname.startsWith('/api/')){
        const op=url.pathname.split('/').pop();
        ops.push(op);
        const data={me:authenticated?{admin:true,status:'approved',linked:true}:null,dashboard:sample,activityPage:{page:[],isDone:true},preview:{member:true,company:'Sky Harbour',reports:sample.reports,submissions:[]}}[op];
        return route.fulfill({status:data?200:403,contentType:'application/json',body:JSON.stringify(data||{})});
      }
      const res=await worker.fetch(new Request(url),env);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    await page.goto(internal+'/portal');
    const menu=page.getByRole('combobox',{name:'Internal management section'});
    await page.getByRole('heading',{name:'Customer Review',exact:true}).waitFor();
    assert.equal(await menu.inputValue(),'customers');
    for(const [key,label] of [['users','Manage Users'],['activity','Activity Log'],['view-as','View as'],['customers','Customer Review']]){
      await menu.selectOption(key);
      await page.getByRole('heading',{name:label,exact:true}).waitFor();
    }
    await page.getByRole('link',{name:'Open account demo'}).click();
    await page.getByRole('button',{name:/Orchard Air/}).click();
    await page.getByLabel('Account type').selectOption('Site owner');
    await page.getByRole('button',{name:/Preview portal/}).click();
    await page.getByLabel('Site name').fill('Demo campus');
    await page.getByLabel('Address or city').fill('Houston');
    await page.getByRole('button',{name:'Submit site'}).click();
    await page.getByRole('button',{name:/Back to Customer Review/}).click();
    await page.getByRole('button',{name:'Draft study'}).click();
    await page.getByLabel('Findings or summary from your study').fill('Confirm utility capacity.');
    await page.getByRole('button',{name:'Save draft'}).click();
    await page.getByRole('button',{name:'Share study'}).click();
    await page.getByRole('button',{name:/Preview portal/}).click();
    await page.getByRole('button',{name:'Studies',exact:true}).click();
    await page.getByRole('heading',{name:'Demo campus · Capacity study'}).waitFor();
    await menu.selectOption('customers');
    await page.getByRole('link',{name:'View as customer'}).click();
    await page.getByText('Read-only preview',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Site Owners',exact:true}).click();
    await page.getByRole('button',{name:/Assess your site/}).first().click();
    assert.ok(await page.getByRole('button',{name:'Submit site'}).isDisabled());
    await page.getByRole('link',{name:/Exit preview/}).click();
    await menu.waitFor();
    assert.equal(await menu.inputValue(),'view-as');
    assert.ok(!ops.some(op=>['submit','share','approve'].includes(op)));
    authenticated=false;
    await page.goto(app+'/portal');
    await page.getByRole('link',{name:'Want compute?',exact:true}).waitFor();
    assert.equal(await page.getByRole('group',{name:'Sky Harbour workspace'}).count(),0);
    await page.goto(internal+'/portal');
    await page.getByRole('button',{name:'Continue with Google'}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
}
