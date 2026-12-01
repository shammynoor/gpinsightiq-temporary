(function(root){
'use strict';
const categories=new Set(['Planned','Routine','Weekly Urgent','Daily Urgent']);
const statuses=new Set(['available','blocked','embargoed']);
const validCounts=c=>c&&['booked','open','embargoed','blocked','missedEmpty'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0);
const pct=n=>Number.isFinite(n)?Math.max(0,Math.min(15,n)):0;
const roundUp=n=>Math.max(0,Math.ceil(n-1e-9));
const plusDays=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
function solve(data,options,solver){
 if(!data||!Array.isArray(data.weeks)||!/^\d{4}-\d{2}-\d{2}$/.test(data.today||''))throw Error('Practice data is unavailable.');
 if(options.filtered||!data.asOf||data.unmapped||data.forecastFiltered)throw Error('Optimisation requires an unfiltered report, a report timestamp and complete category and forecast settings.');
 if(!solver?.solve)throw Error('The optimiser is unavailable.');
 const samePct=pct(options.sameDayShortfall),weeklyPct=pct(options.weeklyShortfall),wait=Math.max(1,Math.min(8,Math.round(Number(options.routineWait)||4))),waitEnd=plusDays(data.today,7*wait);
 const weighted=options.priorityWeights!==undefined;if(weighted&&(!root.SlotReleasePriorities||!root.SlotReleasePriorities.valid(options.priorityWeights)))throw Error('Priority weights are invalid.');
 const model={optimize:'same',opType:'min',constraints:{},variables:{},ints:{},binaries:{}};let seq=0;
 const constraint=b=>{const id='c'+seq++;model.constraints[id]=b;return id},variable=(weights={},integer=true)=>{const id='x'+seq++;model.variables[id]=weights;if(integer)model.ints[id]=1;return id},add=(id,c,n)=>{if(n)model.variables[id][c]=(model.variables[id][c]||0)+n;};
 const needByWeek=[],routineByWeek=[],priorityByWeek=[],careScaleByWeek=[],days=new Map(),changes=[],raw=[];
 // Each week has its own worst relative shortfall and excess, so an unfixable
 // shortfall in one week does not prevent improvements in another.

 for(const [index,w]of data.weeks.entries()){
  // Daily urgency combines the worst and average day; weekly urgency is scored separately.
  const priority=weighted?root.SlotReleasePriorities.forWeek(options.priorityWeights,index):null;priorityByWeek.push(priority);const plannedCounts=w.planned?.liveCounts,plannedTotal=validCounts(plannedCounts)?plannedCounts.booked+plannedCounts.open+plannedCounts.embargoed+plannedCounts.blocked:0,plannedCandidates=(w.candidates||[]).filter(c=>c&&c.source==='Planned'&&c.date>=data.today&&c.slot&&c.mode&&statuses.has(c.status)&&Number.isSafeInteger(c.count)&&c.count>0).reduce((sum,c)=>sum+c.count,0),careScale=Math.max(1,Number.isFinite(w.routine?.need)&&w.routine.need>0?roundUp(w.routine.need):0,plannedTotal,plannedCandidates);careScaleByWeek.push(careScale);const activeDays=Math.max(1,(w.days||[]).filter(day=>!day.bankHoliday&&day.date>=data.today&&Number.isFinite(day.need)&&day.need>0&&validCounts(day.liveCounts)).length);const worstShortfall=variable({fair:1,...(weighted?{score:priority.dailyUrgent/200}:{})},false),worstExcess=variable({excessFair:1},false);
  const makeNeed=(base,target,kind)=>{
   const row=constraint({min:target-base}),slack=variable({urgent:1,...(weighted&&target>0?{score:kind==='same'?priority.dailyUrgent/(200*target*activeDays):priority.weeklyUrgent/(100*target)}:{})}),excessRow=constraint({max:target-base});
   add(slack,row,1);
   if(target>0){if(!weighted||kind==='same'){const fairRow=constraint({max:0});add(slack,fairRow,1);add(worstShortfall,fairRow,-target);}add(worstExcess,excessRow,-target);}else{const unmeasuredExcess=variable({},false);add(unmeasuredExcess,excessRow,-1);}
   return {target,base,constraint:row,slack,excessRow,kind};
  };
  const weeklyValid=Number.isFinite(w.weekly?.need)&&w.weekly.need>=0&&validCounts(w.weekly.liveCounts);
  let weekly=null;if(weeklyValid){const count=w.weekly.liveCounts,base=count.booked+count.open+count.embargoed,target=roundUp(w.weekly.need*(1-weeklyPct/100));weekly={...makeNeed(base,target,'weekly'),index,inflowLimit:constraint({max:Math.max(0,target-base)})};}
  needByWeek.push(weekly);
  let weekRoutine=null;if(weighted&&w.known&&Number.isFinite(w.routine?.need)&&w.routine.need>0&&validCounts(w.routine.liveCounts)){const count=w.routine.liveCounts,base=count.booked+count.open+count.embargoed+count.blocked,target=roundUp(w.routine.need),row=constraint({min:target-base}),slack=variable({score:priority.routine/(100*careScale)}),inflowLimit=constraint({max:Math.max(1,target-base)});add(slack,row,1);weekRoutine={constraint:row,inflowLimit,target,base};}routineByWeek.push(weekRoutine);
  for(const day of w.days||[]){if(day.bankHoliday||day.date<data.today)continue;if(!Number.isFinite(day.need)||day.need<0||!validCounts(day.liveCounts))continue;const c=day.liveCounts,base=c.booked+c.open+c.embargoed+c.blocked,target=roundUp(day.need*(1-samePct/100)),gap=Math.max(0,target-base),excess=Math.max(0,base-roundUp(day.need)),daily={...makeNeed(base,target,'same'),gap,index,excess,skipped:gap<=2};
   if(gap>2){const switchVar=variable({},false);model.binaries[switchVar]=1;daily.upper=constraint({max:0});daily.lower=constraint({min:0});add(switchVar,daily.upper,-gap);add(switchVar,daily.lower,-3);}
   days.set(day.date,daily);
  }
  for(const c of w.candidates||[]){if(!c||!categories.has(c.source)||!statuses.has(c.status)||!Number.isSafeInteger(c.count)||c.count<=0||!c.date||c.date<data.today||!c.slot||!c.mode)continue;if(c.source==='Weekly Urgent'&&(!weeklyValid||c.status==='blocked'))continue;raw.push({...c,index});}
 }
 // Equal candidates are interchangeable, and grouping keeps the integer model compact.
 const grouped=new Map();for(const c of raw){const key=JSON.stringify([c.index,c.date,c.slot,c.mode,c.source,c.status,c.routineMatch]);const old=grouped.get(key);if(old)old.count+=c.count;else grouped.set(key,{...c});}
 const urgentCandidatesByDay=new Map(),weeklyCandidatesByWeek=new Map();for(const item of grouped.values()){if(item.source==='Daily Urgent'&&item.routineMatch!==false&&days.has(item.date))urgentCandidatesByDay.set(item.date,(urgentCandidatesByDay.get(item.date)||0)+item.count);if(item.source==='Weekly Urgent'&&item.routineMatch!==false)weeklyCandidatesByWeek.set(item.index,(weeklyCandidatesByWeek.get(item.index)||0)+item.count);}
 // Limit the share of eligible urgent slots moved to routine by its weight.
 // A higher-priority urgent source contributes only surplus above its adjusted target.
 // Round down so very small weights can produce no conversion.
 const routineSourceLimits=new Map();if(weighted)for(const [index,priority] of priorityByWeek.entries()){
  let dailyEligible=0;for(const [date,count] of urgentCandidatesByDay){const day=days.get(date);if(day.index===index)dailyEligible+=priority.routine<priority.dailyUrgent?Math.min(count,Math.max(0,day.base-day.target)):count;}
  const weekly=needByWeek[index],weeklyCount=weeklyCandidatesByWeek.get(index)||0,weeklyEligible=priority.routine<priority.weeklyUrgent?(weekly?Math.min(weeklyCount,Math.max(0,weekly.base-weekly.target)):0):weeklyCount;
  routineSourceLimits.set(index+'|Daily Urgent',constraint({max:Math.floor(dailyEligible*priority.routine/100+1e-9)}));
  routineSourceLimits.set(index+'|Weekly Urgent',constraint({max:Math.floor(weeklyEligible*priority.routine/100+1e-9)}));
 }
 const relevant=data.weeks.filter(w=>(w.days||[]).some(d=>d.date>=data.today&&d.date<=waitEnd));
 const last=data.weeks.at(-1)?.days?.at(-1)?.date;
 const routineKnown=!!last&&waitEnd<=last&&relevant.length>0&&relevant.every(w=>w.known&&w.routineOpenByDate&&typeof w.routineOpenByDate==='object');
 let routine=null;if(routineKnown){const open=relevant.reduce((n,w)=>n+Object.entries(w.routineOpenByDate).reduce((sum,[date,count])=>sum+(date>=data.today&&date<=waitEnd&&Number.isSafeInteger(count)&&count>=0?count:0),0),0);routine={open,constraint:constraint({min:1-open}),inflowLimit:weighted?null:constraint({max:Math.max(0,1-open)}),slack:variable({routine:1,...(weighted?{score:Math.max(...priorityByWeek.slice(0,Math.min(priorityByWeek.length,wait+1)).map(p=>p.routine))/100}:{})})};add(routine.slack,routine.constraint,1);}
 for(const c of grouped.values()){
  const capacity=constraint({max:c.count}),daily=days.get(c.date),weekly=needByWeek[c.index],weekRoutine=routineByWeek[c.index],priority=priorityByWeek[c.index],careScale=careScaleByWeek[c.index];
  const destinations=[];if(daily?.upper&&c.source!=='Daily Urgent')destinations.push('same');if(weekly&&c.source!=='Weekly Urgent'&&(c.source!=='Daily Urgent'||daily))destinations.push('weekly');if(c.routineMatch!==false&&(c.source==='Planned'||c.source==='Daily Urgent'&&daily||weighted&&c.source==='Weekly Urgent'&&weekly)&&((weighted&&weekRoutine)||routine&&c.date<=waitEnd))destinations.push('routine');
  for(const target of destinations){const weights={conversions:1,sourcePreference:c.source==='Planned'?0:1,open:c.status==='available'?1:0,routineRemoved:c.source==='Routine'?1:0,urgentRemoved:c.source==='Daily Urgent'||c.source==='Weekly Urgent'?1:0,plannedRemoved:c.source==='Planned'?1:0,nonSurplus:target!=='same'&&c.source!=='Daily Urgent'?1:0,largestExcess:c.source==='Daily Urgent'&&target!=='same'?-(daily?.excess||0):0,blocked:c.status==='blocked'?1:0,...(weighted&&c.source==='Planned'?{score:priority.planned/(100*careScale)}:{})};const id=variable(weights);add(id,capacity,1);
   if(target==='same'){add(id,daily.constraint,1);add(id,daily.excessRow,1);add(id,daily.upper,1);add(id,daily.lower,1);if(c.source==='Weekly Urgent'&&weekly){add(id,weekly.constraint,-1);add(id,weekly.excessRow,-1);add(id,weekly.inflowLimit,-1);}}
   if(target==='weekly'){add(id,weekly.constraint,1);add(id,weekly.excessRow,1);add(id,weekly.inflowLimit,1);}
   if(weighted&&target==='routine'&&c.source==='Weekly Urgent'&&weekly){add(id,weekly.constraint,-1);add(id,weekly.excessRow,-1);add(id,weekly.inflowLimit,-1);}
   if(c.source==='Daily Urgent'&&(target==='weekly'||target==='routine')){add(id,daily.constraint,-1);add(id,daily.excessRow,-1);}
   if(weekRoutine&&c.source==='Routine'){add(id,weekRoutine.constraint,-1);add(id,weekRoutine.inflowLimit,-1);}
   if(weekRoutine&&target==='routine'){add(id,weekRoutine.constraint,1);add(id,weekRoutine.inflowLimit,1);}
   if(routine&&c.routineMatch!==false&&c.source==='Routine'&&c.status==='available'&&c.date<=waitEnd){add(id,routine.constraint,-1);if(!weighted)add(id,routine.inflowLimit,-1);}
   if(routine&&target==='routine'&&c.date<=waitEnd){add(id,routine.constraint,1);if(!weighted)add(id,routine.inflowLimit,1);}
   if(weighted&&target==='routine'){const sourceLimit=routineSourceLimits.get(c.index+'|'+c.source);if(sourceLimit)add(id,sourceLimit,1);}
   changes.push({id,target,...c});
  }
 }
 const started=Date.now(),deadline=started+Math.min(12000,Math.max(1000,Number(options.timeLimit)||9000));let result=null,tieBreaksComplete=true,balancingConfirmed=!weighted;const phases=weighted?['score','conversions','sourcePreference','excessFair','largestExcess','open','blocked']:['fair','urgent',...(routine?['routine']:[]),'routineRemoved','urgentRemoved','excessFair','conversions','plannedRemoved','nonSurplus','largestExcess','open','blocked'];
 for(const phase of phases){if(deadline-Date.now()<20){if(weighted&&result){tieBreaksComplete=false;break;}throw Error('The optimiser reached its time limit before confirming its priorities.');}model.optimize=phase;const next=solver.solve(model,{timeLimit:Math.max(1,deadline-Date.now()),values:result?.values});if(!next?.feasible||!next.optimal||!next.values){if(weighted&&result){tieBreaksComplete=false;break;}throw Error('The optimiser could not confirm a complete plan within the time limit.');}result=next;if(phase==='excessFair')balancingConfirmed=true;
  const objective=Object.entries(model.variables).reduce((n,[id,v])=>n+(v[phase]||0)*(result.values[id]||0),0);const bound=constraint({max:(phase==='score'||phase==='fair'||phase==='excessFair'?objective:Math.round(objective))+1e-7});for(const [id,v]of Object.entries(model.variables))add(id,bound,v[phase]||0);
 }
 const selected=[];for(const c of changes){const n=result.values[c.id]??0,whole=Math.round(n);if(!Number.isFinite(n)||Math.abs(n-whole)>1e-6||whole<0||whole>c.count)throw Error('The optimiser returned an invalid plan.');if(whole>0)selected.push({...c,count:whole});}
 // Verify the model independently before showing any suggestion.
 const totals=Object.fromEntries(Object.keys(model.constraints).map(id=>[id,0]));for(const [id,coeff]of Object.entries(model.variables)){const raw=result.values[id]??0,integer=!!(model.ints[id]||model.binaries[id]);if(!Number.isFinite(raw)||raw< -1e-6)throw Error('The optimised plan did not pass its checks.');if(integer&&Math.abs(raw-Math.round(raw))>1e-6)throw Error('The optimised plan did not pass its checks.');const value=integer?Math.round(raw):raw;if(model.binaries[id]&&value>1)throw Error('The optimised plan did not pass its checks.');for(const [row,n]of Object.entries(coeff))if(Object.hasOwn(totals,row))totals[row]+=value*n;}
 for(const [id,row]of Object.entries(model.constraints)){const n=totals[id];if(row.min!=null&&n<row.min-1e-5||row.max!=null&&n>row.max+1e-5)throw Error('The optimised plan did not pass its checks.');}
 const weekResults=data.weeks.map((w,index)=>{const chosen=selected.filter(c=>c.index===index),removed=chosen.filter(c=>c.source==='Routine').reduce((n,c)=>n+c.count,0),added=chosen.filter(c=>c.target==='routine').reduce((n,c)=>n+c.count,0),count=w.routine?.counts;let routineImpact=null;if((removed||added)&&validCounts(count)&&Number.isFinite(w.routine?.need)){const base=count.booked+count.open+count.embargoed+count.blocked+count.missedEmpty;routineImpact={before:Math.max(0,w.routine.need-base),after:Math.max(0,w.routine.need-base+removed-added),openRemoved:chosen.filter(c=>c.source==='Routine'&&c.status==='available').reduce((n,c)=>n+c.count,0)};}return {weekStart:w.weekStart,changes:chosen,routineImpact,same:(w.days||[]).map(d=>{const item=days.get(d.date);return {date:d.date,unavailable:!item&&!d.bankHoliday&&d.date>=data.today,remaining:item?.slack?Math.round(result.values[item.slack]||0):0,withinSmallThreshold:!!item?.skipped};}),weekly:needByWeek[index]?{remaining:Math.round(result.values[needByWeek[index].slack]||0)}:null};});
 return {weeks:weekResults,routine:routine?{availableBefore:routine.open,shortfall:Math.round(result.values[routine.slack]||0),waitEnd}:null,solver:'HiGHS',proven:true,tieBreaksComplete,balancingConfirmed};
}
root.SlotReleaseOptimizer={solve};
})(typeof window==='undefined'?globalThis:window);
