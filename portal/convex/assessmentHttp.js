import { makeFunctionReference } from 'convex/server';
const ref=name=>makeFunctionReference('assessments:'+name);
const maxBytes=18*1024*1024;
const names=new Set('site type typeOther address space control controlOther layout utility meters capacity unit basis voltage peak period tariff timezone growth extra schedule onsite isp fiber speed second network zone jurisdiction allowed parcel limits contact email energyRate demandRate'.split(' '));
const uploads=new Set(['plan','proof','interval','bills','zdocs']);
const json=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function acceptAssessment(ctx,request,digest){
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) return json({error:'Send the assessment form.'},415);
  if(Number(request.headers.get('content-length'))>maxBytes+256*1024) return json({error:'Attachments exceed 18 MB.'},413);
  if(!await ctx.runMutation(ref('admit'),{})) return json({error:'Too many submissions. Try again in a minute.'},429);
  let form;
  try { form=await request.formData(); } catch { return json({error:'Unable to read the submitted form.'},400); }
  const answers={},incoming=[];
  let bytes=0;
  for(const [key,value] of form){
    if(typeof value==='string'){
      if(!names.has(key)) continue;
      if(value.length>3000||Object.hasOwn(answers,key)) return json({error:'Check the length and number of your answers.'},400);
      answers[key]=value;
    }else if(value.size){
      bytes+=value.size;
      if(!uploads.has(key)||value.name.length>200||!value.name.trim()||incoming.length>=24||bytes>maxBytes)
        return json({error:'Use up to 24 files totaling 18 MB.'},400);
      incoming.push({kind:key,file:value});
    }
  }
  for(const [key,label] of [['type','site type'],['control','relationship to the property']]){
    const detail=key+'Other';
    if(answers[key]!=='Other') delete answers[detail];
    else if(!answers[detail]?.trim()) return json({error:'Please describe your '+label+'.'},400);
  }
  const requestId=form.get('requestId');
  if(!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(requestId)||!answers.site?.trim()||!answers.address?.trim()||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answers.email||'')||form.get('consent')!=='yes')
    return json({error:'Enter the site, address and email and confirm submission.'},400);
  for(const [key,maximum] of Object.entries({capacity:1000000,peak:1e9,extra:1e9,energyRate:10,demandRate:1000})){
    const val=answers[key];
    if(val && (!Number.isFinite(Number(val))||Number(val)<0||Number(val)>maximum))
      return json({error:'Check the value for '+key+'.'},400);
  }
  answers.consent='yes';
  const files=[];
  try {
    for(const {kind,file} of incoming) files.push({kind,name:file.name,size:file.size,blob:await ctx.storage.store(file)});
  } catch {
    for(const f of files) await ctx.storage.delete(f.blob);
    return json({error:'Upload interrupted. Please retry.'},503);
  }
  try {
    const result=await ctx.runMutation(ref('accept'),{requestId,digest,answers,files});
    return result.conflict ? json({error:'This reference already belongs to a different submission. Reload before sending a new assessment.'},409) : json(result,201);
  }
  catch(e){for(const f of files) await ctx.storage.delete(f.blob); throw e;}
}
