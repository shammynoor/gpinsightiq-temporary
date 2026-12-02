(function(root){
'use strict';
const shift=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const monday=day=>shift(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7));
const counts=(booked,open,converted)=>({booked,open,embargoed:converted,blocked:0,missedEmpty:0,bookedExtra:0});
function generate(today,scale=1){
 const first=monday(today),round=x=>Math.round(x*scale);
 return Array.from({length:8},(_,index)=>({weekStart:shift(first,7*index),bank:round(550),days:Array.from({length:5},(_,d)=>({date:shift(first,7*index+d),need:round([42,37,36,34,29][d])})),weeklyNeed:round(85),routineNeed:round(150),plannedCapacity:round(105)}));
}
function allocate(week,index,weights,settings){
 const proximity=Math.max(0,1-index/8),urgentProgress=[1,.78,.58,.4,.26,.16,.09,.04][index]??0;
 let bank=week.bank;
 const take=n=>{const result=Math.min(bank,Math.max(0,Math.round(n)));bank-=result;return result};
 // Planned care is a real allocation, made as follow-ups are arranged, not a reserve.
 const plannedTotal=take(week.plannedCapacity*(.2+.7*proximity));
 const plannedBooked=Math.floor(plannedTotal*.8);
 const planned={need:null,counts:counts(plannedBooked,plannedTotal-plannedBooked,0)};
 // A slot transferred out of the bank appears once in its destination bar.
 const days=week.days.map(day=>{
  const target=Math.ceil(day.need*(1-(settings.sameShortfall||0)/100));
  const total=take(target*urgentProgress);
  const booked=day.date===settings.today?Math.floor(total*.35):0;
  return {...day,counts:counts(booked,0,total-booked)};
 });
 const weeklyTarget=Math.ceil(week.weeklyNeed*(1-(settings.weeklyShortfall||0)/100));
 const weeklyTotal=take(weeklyTarget*urgentProgress),weeklyBooked=Math.floor(weeklyTotal*proximity*.4);
 const weekly={need:week.weeklyNeed,counts:counts(weeklyBooked,0,weeklyTotal-weeklyBooked)};
 // Priority affects how early routine opens; the current-week target is filled when possible.
 const routineEligible=index<settings.routineWait&&weights.routine>0;
 const routineProgress=routineEligible?Math.pow(proximity,1.6-1.1*weights.routine/100)*(settings.routineFraction??1):0;
 const routineTotal=take(week.routineNeed*routineProgress),routineBooked=Math.floor(routineTotal*proximity*.7);
 const routine={need:week.routineNeed,counts:counts(routineBooked,routineTotal-routineBooked,0)};
 const dailyTotal=days.reduce((n,d)=>n+d.counts.booked+d.counts.embargoed,0);
 return {days,weekly,routine,planned,bankInitial:week.bank,unallocated:bank,dailyTotal,weeklyTotal,routineTotal,plannedTotal,routineEligible};
}
root.FlexiSimulation={generate,allocate,shift,monday};
})(typeof window==='undefined'?globalThis:window);
