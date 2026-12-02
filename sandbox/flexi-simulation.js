(function(root){
'use strict';
const shift=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const monday=day=>shift(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7));
const counts=(booked,open,embargoed=0)=>({booked,open,embargoed,blocked:0,missedEmpty:0,bookedExtra:0});
function generate(today,scale=1){
 const first=monday(today),round=x=>Math.round(x*scale);
 return Array.from({length:8},(_,i)=>{
  const weekStart=shift(first,7*i),progress=7-i;
  const days=Array.from({length:5},(_,d)=>({date:shift(weekStart,d),need:round([42,37,36,34,29][d]),counts:counts(round(Math.max(0,progress*2-d)),0,round([23,21,20,20,17][d]))}));
  return {weekStart,days,weekly:{need:round(85),counts:counts(round(progress*4),0,round(28))},routine:{need:round(150),counts:counts(round(progress*10),round(9))},planned:{need:round(105),counts:counts(round(progress*7),round(14))},flex:round(45+i*19)};
 });
}
function allocate(week,index,weights,settings){
 const total=week.flex, available=entry=>entry.counts.booked+entry.counts.open+entry.counts.embargoed;
 const days=week.days.filter(d=>d.date>=settings.today),dailyNeed=days.reduce((n,d)=>n+Math.max(0,Math.ceil(d.need*(1-settings.sameShortfall/100))-available(d)),0);
 const weeklyNeed=Math.max(0,Math.ceil(week.weekly.need*(1-settings.weeklyShortfall/100))-available(week.weekly));
 const plannedNeed=Math.max(0,week.planned.need-available(week.planned));
 const routineNeed=Math.max(0,week.routine.need-available(week.routine));
 const proximity=[1,.85,.7,.55,.42,.32,.23,.15][index];
 let left=total;
 // Reserves are advisory allocations of the same pool, never separate capacity.
 const urgent=Math.min(left,Math.ceil((dailyNeed+weeklyNeed)*proximity));left-=urgent;
 const planned=Math.min(left,Math.ceil(plannedNeed*(.45+.5*proximity)));left-=planned;
 const routineEligible=index<settings.routineWait;
 const routine=routineEligible?Math.min(left,routineNeed,Math.floor(total*weights.routine/100*proximity*(settings.routineFraction??1))):0;left-=routine;
 return {total,urgent,planned,routine,unallocated:left,dailyNeed,weeklyNeed,plannedNeed,routineNeed,routineEligible,weights};
}
root.FlexiSimulation={generate,allocate,shift,monday};
})(typeof window==='undefined'?globalThis:window);
