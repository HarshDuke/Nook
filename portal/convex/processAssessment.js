"use node";
import { internalActionGeneric as action, makeFunctionReference } from 'convex/server';
import { v } from 'convex/values';
import { normalizeIntervals, evaluateSite, version } from '../../src/assessment/engine.mjs';
const ref=name=>makeFunctionReference('assessments:'+name);

export const process = action({
  args:{id:v.id('assessments'),revision:v.number()},handler:async(ctx,{id,revision})=>{
    const row=await ctx.runQuery(ref('input'),{id});
    if (!row||row.revision!==revision||row.status!=='queued') return;
    let profile, report, normalized;
    try {
      const exports=[];
      for(const f of row.files.filter(f=>f.kind==='interval')){
        if(!/\.csv$/i.test(f.name)) continue;
        const blob=await ctx.storage.get(f.blob);
        if (!blob) throw Error('A stored interval export could not be read.');
        exports.push({name:f.name,text:await blob.text()});
      }
      let issue;
      if(exports.length){
        try {normalized=normalizeIntervals(exports);}
        catch(e){issue=e.message;}
      }
      if(normalized) profile=await ctx.storage.store(new Blob([JSON.stringify(normalized)],{type:'application/json'}));
      report=evaluateSite(row.answers,row.files.map(f=>f.kind),normalized,issue,row.overrides);
    } catch(e) {
      await ctx.runMutation(ref('finish'),{id,revision,status:'processing error',
        report:{version,gaps:[String(e.message).slice(0,500)],scenarios:[]},...(profile?{profile}:{})});
      return;
    }
    await ctx.runMutation(ref('finish'),{id,revision,status:report.scenarios.some(s=>s.finance)?'ROI modeled':'needs review',
      report,...(profile?{profile}:{})});
  }
});
