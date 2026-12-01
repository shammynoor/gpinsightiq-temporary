(function(root){
'use strict';
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const validCounts=c=>c&&['booked','open','embargoed','blocked','missedEmpty'].every(k=>Number.isFinite(c[k])&&c[k]>=0);
function recommendations(week,data,filtered,shortfallPercent=0,routineWaitWeeks=4,report=null,weeklyShortfallPercent=0){
 const tolerance=Number.isFinite(shortfallPercent)?Math.max(0,Math.min(15,shortfallPercent)):0;
 const weeklyTolerance=Number.isFinite(weeklyShortfallPercent)?Math.max(0,Math.min(15,weeklyShortfallPercent)):0;
 if(filtered)return ['Turn on all clinician, locum and consult-mode filters to compare whole-practice capacity with the whole-practice forecasts.'];
 if(!data.asOf)return ['The Slot Report timestamp is unavailable. Refresh the report before reviewing changes.'];
 if(data.unmapped||data.forecastFiltered)return ['Some slots or urgent forecast types are not fully classified or included. Check the report and forecast settings before using the figures to change slots.'];
 const items=[],missing=[];
 const pool=(week.candidates||[]).filter(c=>c&&Number.isSafeInteger(c.count)&&c.count>0&&c.date>=data.today&&typeof c.mode==='string'&&c.mode&&typeof c.slot==='string'&&c.slot).map(c=>({...c,remaining:c.count}));
 let routineOpenMoved=0,plannedOpenMoved=0;
 const dailySpare=new Map(),dailyExcess=new Map();for(const day of week.days||[]){if(day.bankHoliday||day.date<data.today||!Number.isFinite(day.need)||!validCounts(day.liveCounts))continue;const c=day.liveCounts,base=c.booked+c.open+c.embargoed+c.blocked,target=Math.ceil(day.need*(1-tolerance/100)-1e-9);dailySpare.set(day.date,Math.max(0,base-target));dailyExcess.set(day.date,Math.max(0,base-Math.ceil(day.need-1e-9)));}
 const wc=week.weekly?.counts;let weeklySpare=validCounts(wc)&&Number.isFinite(week.weekly?.need)?Math.max(0,Math.floor(wc.booked+wc.open+wc.embargoed-week.weekly.need*(1-weeklyTolerance/100)+1e-9)):0;
 function propose(target,gap,date,options={}){
  if(!gap)return;
  let left=gap;const proposals=[];
  // Hold back open slots until other unbooked options have been considered.
  const choices=pool.filter(c=>c.remaining>0&&(!date||c.date===date)&&(!options.routineSourcesOnly||c.routineMatch!==false&&(c.source==='Planned'||c.source==='Daily Urgent'))&&(!options.end||c.date<=options.end)&&(c.source!=='Weekly Urgent'||!!date&&weeklySpare>0)&&(c.source!=='Daily Urgent'||!date&&(dailySpare.get(c.date)||0)>0)).sort((a,b)=>(a.source==='Daily Urgent'?0:a.source==='Planned'?1:a.source==='Weekly Urgent'?2:3)-(b.source==='Daily Urgent'?0:b.source==='Planned'?1:b.source==='Weekly Urgent'?2:3)||(a.source==='Daily Urgent'&&b.source==='Daily Urgent'?(dailyExcess.get(b.date)||0)-(dailyExcess.get(a.date)||0):0)||(a.status==='available')-(b.status==='available')||a.date.localeCompare(b.date)||a.slot.localeCompare(b.slot));
  const ordinary=choices.filter(c=>c.source!=='Weekly Urgent').reduce((n,c)=>n+c.remaining,0),weeklyChoices=choices.filter(c=>c.source==='Weekly Urgent').reduce((n,c)=>n+c.remaining,0),possible=ordinary+Math.min(weeklySpare,weeklyChoices);
  if(date&&Math.min(gap,possible)<=2){if(report)report.unmet.push({target,count:gap,smallOrNone:true});return;}
  for(const c of choices){if(!left)break;const n=Math.min(left,c.remaining,c.source==='Weekly Urgent'?weeklySpare:c.source==='Daily Urgent'?(dailySpare.get(c.date)||0):Infinity);if(!n)continue;c.remaining-=n;left-=n;if(c.source==='Weekly Urgent')weeklySpare-=n;if(c.source==='Daily Urgent')dailySpare.set(c.date,(dailySpare.get(c.date)||0)-n);if(c.status==='available'){if(c.source==='Planned')plannedOpenMoved+=n;else if(c.source==='Routine'||!c.source)routineOpenMoved+=n;}if(report)report.changes.push({target,date:c.date,slot:c.slot,mode:c.mode,status:c.status,count:n,source:c.source||'Routine',optional:!!options.optional});const day=new Date(c.date+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});proposals.push(n+' '+c.slot+' ('+(c.source==='Planned'?'planned care':c.source==='Weekly Urgent'?'weekly urgent':c.source==='Daily Urgent'?'same-day urgent':'routine')+', '+c.mode+', '+day+', '+(c.status==='available'?'currently open':c.status)+')');}
  if(proposals.length)items.push(target+': review converting '+proposals.join('; ')+'. Check the effect on planned and routine capacity and clinician suitability; keep consult mode unchanged.');
  if(report&&left&&!options.optional)report.unmet.push({target,count:left});
  if(left&&!options.optional)items.push(target+': '+left+' more '+(left===1?'slot is':'slots are')+' needed; no further unbooked candidates with a recorded consult mode were identified'+(date?' on this day':' this week')+'.');
 }

 for(const [index,day] of week.days.entries()){
  if(day.bankHoliday||(data.today&&day.date<data.today))continue;
  if(!Number.isFinite(day.need)||day.need<0||!validCounts(day.counts)){missing.push(weekdays[index]);continue;}
  const allocated=day.counts.booked+day.counts.open+day.counts.embargoed+day.counts.blocked;
  const gap=Math.max(0,Math.ceil(day.need*(1-tolerance/100)-allocated-1e-9));
  if(gap>2){propose(weekdays[index]+' same-day urgent',gap,day.date);items.push(weekdays[index]+': keep same-day urgent slots protected until release on the day.');}
 }
 if(report)report.missing=missing;
 if(missing.length)items.push('Same-day forecast or slot data unavailable for '+missing.join(', ')+'.');
 const current=!!data.today&&week.days.some(day=>day.date===data.today);
 if(report){report.current=current;report.weeklyUnknown=!Number.isFinite(week.weekly?.need)||week.weekly.need<0||!validCounts(week.weekly.counts);report.weeklyBlocked=!!week.weekly?.counts?.blocked;}
 if(!Number.isFinite(week.weekly?.need)||week.weekly.need<0||!validCounts(week.weekly.counts))items.push('Weekly urgent forecast or slot data unavailable; review the report before allocating.');
 else {const c=week.weekly.counts,gap=Math.max(0,Math.ceil(week.weekly.need*(1-weeklyTolerance/100)-c.booked-c.open-c.embargoed-1e-9));if(gap){if(current)items.push('Weekly urgent: this comparison uses the full-week forecast, not a remaining-demand forecast.');if(c.blocked>0)items.push('Weekly urgent: blocked slots are not counted towards this suggestion; check whether they are intended for urgent care.');propose('Weekly urgent',gap);}else if(current)items.push('Weekly urgent: allocated capacity meets '+(weeklyTolerance?'the adjusted target':'the full-week forecast')+'; check remaining demand in EMIS.');}
 const routine=week.routine?.counts,matchedOpen=data.routineScoped?Object.values(week.routineOpenByDate||{}).reduce((a,b)=>a+b,0):routine?.open,wait=Number.isFinite(routineWaitWeeks)?Math.max(1,Math.min(8,Math.round(routineWaitWeeks))):4;
 const endDate=new Date((data.today||'')+'T12:00:00Z');
 const end=Number.isFinite(endDate.getTime())?new Date(endDate.getTime()+wait*7*86400000).toISOString().slice(0,10):null;
 const dates=week.days.map(day=>day.date).filter(date=>date&&(!data.today||date>=data.today));
 const outside=end&&dates.length&&dates[0]>end,partial=end&&dates.length&&dates[0]<=end&&dates[dates.length-1]>end;
 const windowLabel=wait+' '+(wait===1?'week':'weeks');
 if(report){report.routineOutside=outside;report.routinePartial=partial;report.routineWait=windowLabel;report.routineMatchedOpen=matchedOpen;}
 // A weekly total cannot establish unmet routine demand; offer a single example only for review.
 if(validCounts(routine)&&matchedOpen===0&&!outside&&end&&pool.some(c=>c.remaining>0&&c.date<=end&&c.routineMatch!==false&&(c.source==='Planned'||c.source==='Daily Urgent'&&(dailySpare.get(c.date)||0)>0)))propose('Routine if needed',1,null,{routineSourcesOnly:true,end,optional:true});
 if(report){report.openMoved=routineOpenMoved;report.plannedOpenMoved=plannedOpenMoved;}
 if(routineOpenMoved)items.push('The proposed conversions include '+routineOpenMoved+' currently open routine '+(routineOpenMoved===1?'slot':'slots')+'; approving them would reduce routine availability.');
 if(plannedOpenMoved)items.push('The proposed conversions include '+plannedOpenMoved+' currently open planned care '+(plannedOpenMoved===1?'slot':'slots')+'.');
 if(!validCounts(routine)||!Number.isFinite(week.routine?.need)||week.routine.need<0)items.push('Routine forecast or slot data unavailable; review routine availability manually.');
 else if(outside)items.push('Routine: '+routine.open+' open; this week is beyond the '+windowLabel+' wait window.');
 else if(partial)items.push('Routine: '+routine.open+' open this week, which partly overlaps the '+windowLabel+' wait window. Check appointment dates in EMIS.');
 else if(routine.open===0&&routine.embargoed>0)items.push('No routine slots are open this week within the '+windowLabel+' wait window; review held routine slots while protecting urgent capacity.');
 else if(routine.open===0)items.push('No routine slots are open this week within the '+windowLabel+' wait window; review suitable unbooked slots while protecting urgent capacity.');
 else items.push('Routine: '+routine.open+' '+(routine.open===1?'slot is':'slots are')+' open this week within the '+windowLabel+' wait window.');
 if(!items.length)items.push('No shortfall identified in the available forecast and slot data.');
 return items;
}
function review(week,data,filtered,shortfallPercent=0,routineWaitWeeks=4,weeklyShortfallPercent=0){
 const report={changes:[],unmet:[],missing:[],openMoved:0};
 const original=recommendations(week,data,filtered,shortfallPercent,routineWaitWeeks,report,weeklyShortfallPercent);
 if(filtered||!data.asOf||data.unmapped||data.forecastFiltered)return {notice:original.join(' '),sections:[],details:[]};
 const groupFor=target=>target==='Weekly urgent'?'weekly':target==='Routine if needed'?'routine':'same';
 const groups={same:{parts:[],notes:[]},weekly:{parts:[],notes:[]},routine:{parts:[],notes:[]}};
 const totals=new Map();for(const c of report.changes){const key=JSON.stringify([c.target,c.source,c.optional]);totals.set(key,(totals.get(key)||0)+c.count);}
 for(const [key,n] of totals){const [target,source,optional]=JSON.parse(key),label=source==='Planned'?'planned care':source==='Weekly Urgent'?'weekly urgent':source==='Daily Urgent'?'same-day urgent':'routine';groups[groupFor(target)].parts.push((optional?'If needed, consider converting ':'Review converting ')+n+' '+label+' '+(n===1?'slot':'slots')+' to '+target.replace(' if needed',''));}
 for(const entry of report.unmet)groups[groupFor(entry.target)].parts.push(entry.target+' needs '+entry.count+' more; '+(entry.smallOrNone?'no conversion of at least three slots identified':'no further unbooked candidates identified'));
 if(report.missing.length)groups.same.notes.push('Data unavailable for '+report.missing.join(', '));
 if(report.weeklyUnknown)groups.weekly.notes.push('Forecast or slot data unavailable');
 if(report.current&&(report.changes.some(c=>c.target==='Weekly urgent')||report.unmet.some(x=>x.target==='Weekly urgent')))groups.weekly.notes.push('Uses the full-week forecast');
 if(report.weeklyBlocked&&(report.changes.some(c=>c.target==='Weekly urgent')||report.unmet.some(x=>x.target==='Weekly urgent')))groups.weekly.notes.push('Check blocked weekly urgent slots');
 const routine=week.routine?.counts;if(validCounts(routine)){const window=report.routineOutside?'beyond the '+report.routineWait+' wait window':report.routinePartial?'in a week partly within the '+report.routineWait+' wait window':'within the '+report.routineWait+' wait window';groups.routine.notes.push(report.routineMatchedOpen+' '+(data.routineScoped?'matching ':'')+'routine '+(report.routineMatchedOpen===1?'slot is':'slots are')+' currently open '+window);}else groups.routine.notes.push('Slot data unavailable');if(!Number.isFinite(week.routine?.need))groups.routine.notes.push('Routine forecast unavailable');
 const routineMoved=report.changes.filter(c=>c.source==='Routine'&&c.target!=='Routine if needed').reduce((sum,c)=>sum+c.count,0);
 if(routineMoved&&validCounts(routine)&&Number.isFinite(week.routine?.need)){const total=routine.booked+routine.open+routine.embargoed+routine.blocked+routine.missedEmpty;const before=Math.max(0,week.routine.need-total),after=Math.max(0,week.routine.need-total+routineMoved);const fmt=n=>new Intl.NumberFormat('en-GB',{maximumFractionDigits:1}).format(n);groups.routine.notes.push(after>0?'Forecast shortfall would '+(before?'increase from '+fmt(before)+' to '+fmt(after):'be '+fmt(after)):'Capacity would remain at or above forecast');}
 if(report.openMoved)groups.routine.notes.push(report.openMoved+' currently open routine '+(report.openMoved===1?'slot is':'slots are')+' included in urgent suggestions');
 for(const [key,g] of [['same',groups.same],['weekly',groups.weekly],['routine',groups.routine]]){const count=report.changes.filter(c=>groupFor(c.target)===key&&c.source==='Planned'&&c.status==='available').reduce((n,c)=>n+c.count,0);if(count)g.notes.push(count+' currently open planned care '+(count===1?'slot is':'slots are')+' included');}
 const sections=[['Same-day urgent',groups.same],['Weekly urgent',groups.weekly],['Routine',groups.routine]].map(([label,g])=>({label,text:[...g.parts,...g.notes].join('; ')+(g.parts.length||g.notes.length?'.':'No recommendation.')}));
 const grouped=new Map();for(const c of report.changes){const key=JSON.stringify([c.target,c.source,c.date,c.slot,c.mode,c.status]);const old=grouped.get(key);if(old)old.count+=c.count;else grouped.set(key,{...c});}
 const details=[...grouped.values()].map(c=>{const date=new Date(c.date+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});return c.target+': '+c.count+' × '+c.slot+' ('+(c.source==='Planned'?'planned care':c.source==='Weekly Urgent'?'weekly urgent':c.source==='Daily Urgent'?'same-day urgent':'routine')+')'+' · '+c.mode+' · '+date+' · '+(c.status==='available'?'currently open':c.status);});
 return {sections,details};
}
root.SlotReleaseRecommendations={recommendations,review};
})(typeof window==='undefined'?globalThis:window);
