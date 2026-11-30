import { assessmentReference } from './assessmentReference';
import { internalMutationGeneric as mutation, internalQueryGeneric as query, makeFunctionReference } from 'convex/server';
import { v } from 'convex/values';
import { context } from './store';

export const ref = name => makeFunctionReference('assessments:'+name);
const run = makeFunctionReference('processAssessment:process');
export const admit = mutation({
  args:{}, handler:async ({db})=>{
    const bucket='assessment-intake', minute=Math.floor(Date.now()/60000);
    const previous=await db.query('attempts').withIndex('bucket',q=>q.eq('bucket',bucket)).first();
    const count=previous?.minute===minute?previous.count+1:1;
    if (count>12) return false;
    if (previous) await db.patch(previous._id,{minute,count});
    else await db.insert('attempts',{bucket,minute,count});
    return true;
  }
});

export const attachment = v.object({kind:v.string(), name:v.string(), size:v.number(), blob:v.id('_storage')});
export const accept = mutation({
  args:{requestId:v.string(),digest:v.string(),answers:v.any(),files:v.array(attachment)},
  handler:async (ctx,{requestId,digest,answers,files})=>{
    const prior=await ctx.db.query('assessments').withIndex('request',q=>q.eq('requestId',requestId)).unique();
    if(prior) {
      const sameAnswers=Object.keys(answers).length===Object.keys(prior.answers).length &&
        Object.keys(answers).every(key=>prior.answers[key]===answers[key]);
      let sameFiles=prior.files.length===files.length;
      for(let i=0;sameFiles && i<files.length;i++){
        const f=files[i], old=prior.files[i];
        const [current,stored]=await Promise.all([ctx.db.system.get(f.blob),ctx.db.system.get(old.blob)]);
        sameFiles=f.kind===old.kind && f.name===old.name && current?.sha256===stored?.sha256;
      }
      for(const f of files) await ctx.storage.delete(f.blob);
      return sameAnswers && sameFiles ? {reference:await assessmentReference(ctx.db,prior)} : {conflict:true};
    }
    const identity=await context(ctx.db,digest);
    const person=identity?.session.verified && identity.person.status==='approved' && !identity.session.founderEmail ? identity.person._id : null;
    const reference=await assessmentReference(ctx.db);
    const id=await ctx.db.insert('assessments',{requestId,reference,answers,files,status:'queued',revision:1,...(person?{person}:{})});
    if(person) await ctx.db.insert('submissions',{person,site:answers.site,address:answers.address,utility:answers.utility||'',
      connection:[answers.capacity,answers.unit].filter(Boolean).join(' '),consumption:answers.peak||'',future:answers.growth||'',
      internet:answers.fiber||'',zoning:answers.zone||'',notes:'Full assessment '+reference});
    await ctx.scheduler.runAfter(0,run,{id,revision:1});
    return {reference};
  }
});

export const input = query({
  args:{id:v.id('assessments')},handler:({db},{id})=>db.get(id)
});

export const finish = mutation({
  args:{id:v.id('assessments'),revision:v.number(),report:v.any(),profile:v.optional(v.id('_storage')),status:v.string()},
  handler:async (ctx,{id,revision,report,profile,status})=>{
    const row=await ctx.db.get(id);
    if(!row||row.revision!==revision||row.status!=='queued') {
      if(profile) await ctx.storage.delete(profile);
      return;
    }
    if(row.profile) await ctx.storage.delete(row.profile);
    await ctx.db.patch(id,{report,profile,status});
  }
});
