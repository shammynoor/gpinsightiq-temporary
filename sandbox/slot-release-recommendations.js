(function(root){
'use strict';
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const validCounts=c=>c&&['booked','open','embargoed','blocked','missedEmpty'].every(k=>Number.isFinite(c[k])&&c[k]>=0);
function recommendations(week,data,filtered,shortfallPercent=0,routineWaitWeeks=4){
 const tolerance=Number.isFinite(shortfallPercent)?Math.max(0,Math.min(15,shortfallPercent)):0;
 if(filtered)return ['Turn on all clinician, locum and consult-mode filters to compare whole-practice capacity with the whole-practice forecasts.'];
 if(!data.asOf)return ['The Slot Report timestamp is unavailable. Refresh the report before reviewing changes.'];
 if(data.unmapped||data.forecastFiltered)return ['Some slots or urgent forecast types are not fully classified or included. Check the report and forecast settings before using the figures to change slots.'];
 const items=[],missing=[];
 for(const [index,day] of week.days.entries()){
  if(day.bankHoliday||(data.today&&day.date<data.today))continue;
  if(!Number.isFinite(day.need)||day.need<0||!validCounts(day.counts)){missing.push(weekdays[index]);continue;}
  const allocated=day.counts.booked+day.counts.open+day.counts.embargoed+day.counts.blocked;
  const gap=Math.max(0,Math.ceil(day.need*(1-tolerance/100)-allocated-1e-9));
  if(gap)items.push(weekdays[index]+': review allocating '+gap+' more same-day urgent '+(gap===1?'slot':'slots')+'; protect the slots now and release them on the day.');
 }
 if(missing.length)items.push('Same-day forecast or slot data unavailable for '+missing.join(', ')+'.');
 const current=!!data.today&&week.days.some(day=>day.date===data.today);
 if(!Number.isFinite(week.weekly?.need)||week.weekly.need<0||!validCounts(week.weekly.counts))items.push('Weekly urgent forecast or slot data unavailable; review the report before allocating.');
 else if(current)items.push('Review weekly urgent capacity against remaining demand; the forecast shown is for the full week.');
 else {const c=week.weekly.counts,gap=Math.max(0,Math.ceil(week.weekly.need-c.booked-c.open-c.embargoed));if(gap)items.push('Weekly urgent: review allocating '+gap+' more '+(gap===1?'slot':'slots')+' to meet the forecast.');}
 const routine=week.routine?.counts,wait=Number.isFinite(routineWaitWeeks)?Math.max(1,Math.min(8,Math.round(routineWaitWeeks))):4;
 const endDate=new Date((data.today||'')+'T12:00:00Z');
 const end=Number.isFinite(endDate.getTime())?new Date(endDate.getTime()+wait*7*86400000).toISOString().slice(0,10):null;
 const dates=week.days.map(day=>day.date).filter(date=>date&&(!data.today||date>=data.today));
 const outside=end&&dates.length&&dates[0]>end,partial=end&&dates.length&&dates[0]<=end&&dates[dates.length-1]>end;
 const windowLabel=wait+' '+(wait===1?'week':'weeks');
 if(!validCounts(routine)||!Number.isFinite(week.routine?.need)||week.routine.need<0)items.push('Routine forecast or slot data unavailable; review routine availability manually.');
 else if(outside)items.push('Routine: '+routine.open+' open; this week is beyond the '+windowLabel+' wait window.');
 else if(partial)items.push('Routine: '+routine.open+' open this week, which partly overlaps the '+windowLabel+' wait window. Check appointment dates in EMIS.');
 else if(routine.open===0&&routine.embargoed>0)items.push('No routine slots are open this week within the '+windowLabel+' wait window; review held routine slots while protecting urgent capacity.');
 else if(routine.open===0)items.push('No routine slots are open this week within the '+windowLabel+' wait window; review suitable unbooked slots while protecting urgent capacity.');
 else items.push('Routine: '+routine.open+' '+(routine.open===1?'slot is':'slots are')+' open this week within the '+windowLabel+' wait window.');
 if(!items.length)items.push('No shortfall identified in the available forecast and slot data.');
 return items;
}
root.SlotReleaseRecommendations={recommendations};
})(typeof window==='undefined'?globalThis:window);
