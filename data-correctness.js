/* Shared, DOM-free correctness rules. Also loadable by the Node regression suite. */
(function(root){
'use strict';
const shift=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const monday=iso=>shift(iso,-((new Date(iso+'T12:00:00Z').getUTCDay()+6)%7));
function londonDate(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
function dateContext(now){const today=londonDate(now);return {today,week:monday(today),month:today.slice(0,7)}}
function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value}
function coverageFromEntries(entries){
 const ranges=[];
 for(const entry of entries){
  const contribution=entry[1];if(contribution?.kind!=='slot')continue;
  let start='',end='';
  for(const [key] of contribution.maps[1]){
   const date=JSON.parse(key)[0];if(!validDate(date))continue;
   if(!start||date<start)start=date;if(date>end)end=date;
  }
  if(!start)continue;
  // Each cache version contains that file's modification time, not another file's.
  let asOf='';try{const value=JSON.parse(contribution.version)[2];if(value&&Number.isFinite(Date.parse(value)))asOf=londonDate(new Date(value));}catch(_){}
  let segments=[{start,end,asOf}];
  for(const gap of contribution.coverageGaps||[]){
   segments=segments.flatMap(segment=>{
    if(gap.from>segment.end||(gap.end&&gap.end<segment.start))return [segment];
    const remaining=[];
    if(segment.start<gap.from)remaining.push({...segment,end:shift(gap.from,-1)});
    if(gap.end&&gap.end<segment.end)remaining.push({...segment,start:shift(gap.end,1)});
    return remaining;
   });
  }
  ranges.push(...segments);
 }
 return ranges;
}
function firstAppointmentDate(ranges){
 return ranges.reduce((first,{start})=>validDate(start)&&(!first||start<first)?start:first,'');
}
// Phase in the increase for three specified weeks only, to give practices time
// to organise capacity; all later bank holidays receive the full correction.
function weeklyAllocationDay(normal,holiday,weekStart){
 if(Number.isFinite(normal)&&Number.isFinite(holiday)&&normal>holiday&&
    ['2026-12-21','2026-12-28','2027-01-04'].includes(weekStart)){
  return holiday+(normal-holiday)*0.75;
 }
 const values=[normal,holiday].filter(Number.isFinite);
 return values.length?Math.max(...values):undefined;
}
function currentWeekForecastBounds(nowcast,seasonal){
 if(!seasonal||![seasonal.estimate,seasonal.low,seasonal.high].every(Number.isFinite))return {low:nowcast.low,high:nowcast.high};
 // Apply the same full-week error scale to the unobserved share of this week.
 const remainingScale=Math.sqrt(Math.max(0,1-nowcast.fraction));
 const low=nowcast.estimate-(seasonal.estimate-seasonal.low)*remainingScale;
 const high=nowcast.estimate+(seasonal.high-seasonal.estimate)*remainingScale;
 return {low:Math.max(nowcast.observed,Math.floor(low)),high:Math.ceil(high)};
}
function completeWeeks(ranges,today,windowWeeks,{allowLongHistory=false}={}){
 const lastSunday=shift(monday(today),-1);
 const intervals=ranges.filter(r=>validDate(r.start)&&validDate(r.end)).map(r=>({
  start:r.start,end:[r.end,lastSunday,...(validDate(r.asOf)?[shift(r.asOf,-1)]:[])].sort()[0]
 })).filter(r=>r.start<=r.end).sort((a,b)=>a.start.localeCompare(b.start));
 const merged=[];
 for(const r of intervals){const prev=merged.at(-1);if(prev&&r.start<=shift(prev.end,1)){if(r.end>prev.end)prev.end=r.end}else merged.push({...r})}
 // The exports lack explicit coverage metadata. Use each file's unfiltered slot-date
 // span, capped at its snapshot date; never bridge an omitted file/date interval.
 const weeks=[];
 for(const range of merged){
  let day=monday(range.start);if(day<range.start)day=shift(day,7);
  for(;shift(day,4)<=range.end;day=shift(day,7))weeks.push(day);
 }
 if(!weeks.length)return [];
 const requested=Number(windowWeeks)||52;
 const count=Math.max(1,allowLongHistory?requested:Math.min(104,requested));
 const lower=shift(weeks.at(-1),-7*(count-1));
 return [...new Set(weeks.filter(w=>w>=lower))];
}
function roles(saved,appointmentNames,clinicianNames,categoryFor=()=> ''){
 const source=saved&&typeof saved==='object'?saved:{};
 const appointmentTypes=Object.create(null),clinicianGroups=Object.create(null);
 for(const name of appointmentNames){
  const old=Object.hasOwn(source.appointmentTypes||{},name)?source.appointmentTypes[name]:null;
  const fallback=/^routine(\b|$)/i.test(name.trim())?'routine':
   (/same.?day|urgent.?extra|within.?3.?day|^111.?referral$/i.test(name)||categoryFor(name)==='Urgent Care'?'urgent':'other');
  const planned=String(categoryFor(name)||'').trim().toLowerCase()==='planned care';
  appointmentTypes[name]={id:typeof old?.id==='string'?old.id:'appointment:'+encodeURIComponent(name),kind:planned?'other':['urgent','routine','other'].includes(old?.kind)?old.kind:fallback};
 }
 for(const name of clinicianNames){
  const old=Object.hasOwn(source.clinicianGroups||{},name)?source.clinicianGroups[name]:null;
  clinicianGroups[name]={id:typeof old?.id==='string'?old.id:'clinician:'+encodeURIComponent(name),doctor:typeof old?.doctor==='boolean'?old.doctor:/^(doctors?|gps?|general practitioners?|medical practitioners?)$/i.test(name.trim())};
 }
 return {appointmentTypes,clinicianGroups};
}
function renameRole(metadata,dimension,oldName,newName){
 const map=metadata[dimension];if(!map||!Object.hasOwn(map,oldName))return;
 Object.defineProperty(map,newName,{value:map[oldName],writable:true,enumerable:true,configurable:true});if(oldName!==newName)delete map[oldName];
}
function consecutiveBookingPeriods(previous,next,mode,excludedPeriods){
 if(mode==='month')return periodBounds(previous,mode).end===shift(next+'-01',-1);
 let expected=shift(previous,7);
 while(excludedPeriods?.has(expected))expected=shift(expected,7);
 return expected===next;
}
function smoothDemandSeries(points,{level=0,continuous=true,currentPeriod='',periodMode,excludedPeriods}={}){
 if(periodMode){
  // Assign a run before averaging so missing dates and zero bookings cannot bleed into nearby periods.
  let previous,run=0;
  points=[...points].sort((a,b)=>a.date.localeCompare(b.date)).map(point=>{
   if(previous&&!consecutiveBookingPeriods(previous.date,point.date,periodMode,excludedPeriods))run++;
   previous=point;
   return {...point,run};
  });
 }
 const kernels=[[1],[0.5,1,0.5],[1,1,1],[0.5,1,1,1,0.5]],kernel=kernels[Number(level)]||kernels[0],radius=(kernel.length-1)/2;
 const groups=new Map();
 let previous,segment=0;
 for(const point of points){
  if(periodMode&&previous&&(point.run!==previous.run||(point.count===0)!==(previous.count===0)))segment++;
  const key=(continuous?'all':point.year)+':'+segment;
  if(point.date!==currentPeriod){
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(point);
  }
  previous=point;
 }
 const values=new Map();
 for(const group of groups.values())for(let i=0;i<group.length;i++){
  let sum=0,weight=0;for(let offset=-radius;offset<=radius;offset++){const count=group[i+offset]?.count,w=kernel[offset+radius];if(Number.isFinite(count)){sum+=count*w;weight+=w}}
  values.set(group[i],weight?sum/weight:group[i].count);
 }
 return points.map(point=>({...point,smoothed:radius&&point.date!==currentPeriod?values.get(point):point.count}));
}
function periodBounds(key,mode){
 const start=mode==='month'?key.slice(0,7)+'-01':monday(key);
 const d=new Date(start+'T12:00:00Z');
 if(mode==='month')d.setUTCMonth(d.getUTCMonth()+1);else d.setUTCDate(d.getUTCDate()+7);
 return {start,end:shift(d.toISOString().slice(0,10),-1)};
}
function quantile(values,p){
 const sorted=values.filter(Number.isFinite).slice().sort((a,b)=>a-b);if(!sorted.length)return NaN;
 const at=(sorted.length-1)*p,lo=Math.floor(at);return sorted[lo]+(sorted[Math.ceil(at)]-sorted[lo])*(at-lo);
}
function currentPeriodNowcast({mode='week',currentDate,clock,daily=[],timed=[],coverage=[],excludedPeriods=[],closedDates=[],predictionCoverage=.70}={}){
 if(!validDate(currentDate)||!clock||!validDate(clock.date)||!Number.isFinite(clock.minute))return {error:'A dated report snapshot is needed.'};
 const key=mode==='month'?currentDate.slice(0,7):monday(currentDate),bounds=periodBounds(key,mode);
 if(clock.date<bounds.start)return {error:'The latest report predates the current '+mode+'.'};
 if(clock.date>currentDate)return {error:'The report snapshot is in the future.'};
 const minute=Math.max(0,Math.min(1440,clock.minute)),dateCounts=new Map(),rawCounts=new Map();
 for(const row of daily){if(!validDate(row.date)||!Number.isFinite(row.count)||row.count<0)continue;dateCounts.set(row.date,(dateCounts.get(row.date)||0)+row.count);rawCounts.set(row.date,(rawCounts.get(row.date)||0)+(Number.isFinite(row.rawCount)?row.rawCount:row.count))}
 const observedDates=[];
 for(let date=bounds.start;date<=clock.date;date=shift(date,1))observedDates.push(date);
 const observed=observedDates.reduce((n,date)=>n+(dateCounts.get(date)||0),0);
 const rawObserved=observedDates.reduce((n,date)=>n+(rawCounts.get(date)||0),0);
 const unavailable=error=>({error,observed,rawObserved});
 const ranges=coverage.filter(r=>validDate(r.start)&&validDate(r.end)).map(r=>({...r,end:[r.end,shift(bounds.start,-1),...(validDate(r.asOf)?[shift(r.asOf,-1)]:[])].sort()[0]})).filter(r=>r.start<=r.end);
 if(!ranges.length)return unavailable('Report coverage is needed to identify complete history.');
 const earliest=ranges.map(r=>r.start).sort()[0],oldest=mode==='month'?shift(bounds.start,-750):shift(bounds.start,-7*104);
 let cursor=mode==='month'?earliest.slice(0,7)+'-01':monday(earliest);
 const history=[],excluded=new Set(excludedPeriods);
 for(;cursor<bounds.start;){
  const period=periodBounds(cursor,mode),dates=[];for(let date=period.start;date<=period.end;date=shift(date,1))dates.push(date);
  const covered=dates.filter(date=>![0,6].includes(new Date(date+'T12:00:00Z').getUTCDay())).every(date=>ranges.some(r=>date>=r.start&&date<=r.end));
  if(cursor>=oldest&&covered&&!excluded.has(mode==='month'?cursor.slice(0,7):cursor))history.push({dates,total:dates.reduce((n,date)=>n+(dateCounts.get(date)||0),0)});
  cursor=shift(period.end,1);
 }
 const samples=history.slice(mode==='month'?-24:-104),minimum=mode==='month'?6:8;
 if(samples.length<minimum)return unavailable('At least '+minimum+' complete covered '+(mode==='month'?'months':'weeks')+' are needed.');
 const historyDates=new Set(samples.flatMap(p=>p.dates)),weekdaySum=Array(7).fill(0),weekdayDays=Array(7).fill(0),timeTotal=Array(7).fill(0),timeElapsed=Array(7).fill(0);
 for(const date of historyDates){const weekday=new Date(date+'T12:00:00Z').getUTCDay();weekdaySum[weekday]+=dateCounts.get(date)||0;weekdayDays[weekday]++}
 const weekdayWeight=weekdaySum.map((n,i)=>weekdayDays[i]?n/weekdayDays[i]:0);
 if(!weekdaySum.some(n=>n>0))return unavailable('No historical bookings match these filters.');
 for(const row of timed){
  if(!historyDates.has(row.date)||!Number.isFinite(row.minute)||row.minute<0||row.minute>=1440||!Number.isFinite(row.count)||row.count<0)continue;
  const weekday=new Date(row.date+'T12:00:00Z').getUTCDay();timeTotal[weekday]+=row.count;if(row.minute<=minute)timeElapsed[weekday]+=row.count;
 }
 const weekday=new Date(clock.date+'T12:00:00Z').getUTCDay(),timedCoverage=weekdaySum[weekday]>0?Math.min(1,timeTotal[weekday]/weekdaySum[weekday]):0;
 const intradayProfile=timedCoverage>=0.9&&timeTotal[weekday]>0;
 const withinDay=intradayProfile?timeElapsed[weekday]/timeTotal[weekday]:minute/1440;
 const dates=[];for(let date=bounds.start;date<=bounds.end;date=shift(date,1))dates.push(date);
 const weight=date=>weekdayWeight[new Date(date+'T12:00:00Z').getUTCDay()];
 // Match historic samples to the open days of a shortened current week.
 // Actual bookings on closed days still count in the displayed total.
 const closed=new Set(mode==='week'?closedDates:[]);
 const openOffsets=new Set(dates.flatMap((date,index)=>closed.has(date)?[]:[index]));
 const openDates=dates.filter((_,index)=>openOffsets.has(index));
 const fullWeight=openDates.reduce((n,date)=>n+weight(date),0);
 if(!(fullWeight>0))return unavailable('No comparable booking pattern is available.');
 const elapsed=openDates.reduce((n,date)=>n+weight(date)*(date<clock.date?1:date===clock.date?withinDay:0),0);
 const fraction=Math.max(0,Math.min(1,elapsed/fullWeight));
 const comparable=samples.map(sample=>{
  const sampleDates=mode==='week'?sample.dates.filter((_,index)=>openOffsets.has(index)):sample.dates;
  const total=sampleDates.reduce((n,date)=>n+(dateCounts.get(date)||0),0);
  return {dates:sampleDates,total};
 });
 const typical=quantile(comparable.map(p=>p.total),0.5),priorExposure=Math.min(0.25,1/dates.length),prior=Math.max(1,typical*priorExposure);
 const candidates=[];
 for(const sample of comparable){
  let exposure=fraction*sample.dates.reduce((n,date)=>n+weight(date),0),partial=0;
  for(const date of sample.dates){const w=weight(date);if(w<=0)continue;const share=Math.max(0,Math.min(1,exposure/w));partial+=(dateCounts.get(date)||0)*share;exposure-=w;}
  const scale=(observed+prior)/(partial+prior);
  candidates.push(observed+Math.max(0,sample.total-partial)*scale);
 }
 const estimate=Math.max(observed,quantile(candidates,0.5));
 const remaining=Math.max(0,estimate-observed),samplePenalty=Math.max(1,Math.sqrt(12/samples.length));
 // Empirical analogue spread plus a conservative uncertainty floor. This is an
 // indicative finishing range, not a calibrated statistical confidence guarantee.
 const widerInterval=predictionCoverage===.85;
 const tail=widerInterval?.075:.15;
 const z=widerInterval?1.439531471:1.036433389;
 const floorScale=z/1.644853627;
 const spread=Math.max(z*Math.sqrt(remaining),estimate*(intradayProfile?0.25:0.35)*floorScale*Math.sqrt(1-fraction))*samplePenalty;
 const low=Math.max(observed,Math.min(quantile(candidates,tail),estimate-spread));
 const high=Math.max(low,quantile(candidates,1-tail),estimate+spread);
 return {key,mode,estimate,predictionCoverage:widerInterval?.85:.70,low:Math.max(observed,Math.floor(low)),high:Math.ceil(high),observed,rawObserved,fraction,samples:samples.length,intradayProfile,timedCoverage,asOf:{date:clock.date,minute},periodStart:bounds.start,periodEnd:bounds.end};
}

// Prefer labels on their average lines, spreading close averages horizontally.
// Very crowded narrow plots use nearby vertical rows to keep capsules readable.
function averageCapsuleLayout(labels,width,height){
 const placed=[],gap=6,clamp=(v,low,high)=>Math.max(low,Math.min(high,v));
 for(const [i,label] of labels.entries()){
  const w=Math.min(width,label.width),h=Math.min(height,label.height);
  const preferred=labels.length===1?width/2:width*(0.14+0.68*i/(labels.length-1));
  const xs=[clamp(preferred,w/2,width-w/2)];
  for(let x=w/2;x<=width-w/2;x+=Math.max(8,w/4))xs.push(x);
  let position=null;
  for(let row=0;row<=Math.ceil(height/(h+gap))&&!position;row++){
   for(const offset of row?[row*(h+gap),-row*(h+gap)]:[0]){
    const cy=clamp(label.y+offset,h/2,height-h/2);
    for(const cx of xs){
     const box={left:cx-w/2,top:cy-h/2,width:w,height:h};
     if(!placed.some(p=>box.left<p.left+p.width+gap&&box.left+w+gap>p.left&&box.top<p.top+p.height+gap&&box.top+h+gap>p.top)){position=box;break;}
    }
    if(position)break;
   }
  }
  placed.push(position||{left:xs[0]-w/2,top:clamp(label.y-h/2,0,height-h),width:w,height:h});
 }
 return placed;
}

// Select only fully covered seven-day weeks; a missing count in covered data is zero.
function routineCompleteWeeks(weeks,counts,coverage,holidayWeeks){
 const isCovered=day=>coverage.some(range=>range.start<=day&&range.end>=day&&(!validDate(range.asOf)||day<range.asOf));
 return weeks.filter(week=>validDate(week)&&!holidayWeeks.has(week)&&Array.from({length:7},(_,i)=>shift(week,i)).every(isCovered)).flatMap(weekStart=>{
  const count=counts.get(weekStart)??0;return Number.isFinite(count)&&count>=0?[{weekStart,count}]:[];
 });
}
// Recent-weighted level forecast for complete seven-day routine booking weeks.
// It does not impose a seasonal pattern or extrapolate an upward/downward trend.
function routineRecentForecast(observations,currentWeek){
 const rows=(Array.isArray(observations)?observations:[]).filter(row=>validDate(row.weekStart)&&row.weekStart<currentWeek&&Number.isFinite(row.count)&&row.count>=0).sort((a,b)=>a.weekStart.localeCompare(b.weekStart));
 if(!validDate(currentWeek)||rows.length<8||rows.at(-1).weekStart<shift(currentWeek,-28))return null;
 const level=values=>values.slice(-12).reduce((value,count,index)=>index===0?count:.5*count+.5*value,0);
 const estimate=level(rows.map(row=>row.count)),errors=[];
 for(let i=4;i<rows.length;i++)errors.push(rows[i].count-level(rows.slice(Math.max(0,i-12),i).map(row=>row.count)));
 const recentErrors=errors.slice(-52),tail=.075;
 return {level:estimate,sampleWeeks:rows.length,lastWeek:rows.at(-1).weekStart,range(horizon=1){
  const value=Math.max(0,Math.ceil(estimate));if(recentErrors.length<8)return {estimate:value,low:null,high:null};
  const spread=Math.sqrt(1+Math.max(0,horizon-1)/13),lo=quantile(recentErrors,tail),hi=quantile(recentErrors,1-tail);
  return {estimate:value,low:Math.max(0,Math.floor(value+Math.min(0,lo)*spread)),high:Math.ceil(value+Math.max(0,hi)*spread)};
 }};
}

// Approximate a holiday week using the fraction of its usual five weekdays
// that are not England and Wales bank holidays. Actual practice opening is unknown.
function routineForecastForOpenWeekdays(range,weekStart,holidayDates){
 if(!range||!Number.isFinite(range.estimate)||range.estimate<0||!validDate(weekStart)||typeof holidayDates?.has!=='function')return null;
 const openWeekdays=Array.from({length:5},(_,i)=>shift(weekStart,i)).filter(day=>!holidayDates.has(day)).length;
 if(openWeekdays===5)return {...range,openWeekdays,holidayAdjusted:false};
 const factor=openWeekdays/5;
 return {...range,estimate:Math.ceil(range.estimate*factor),low:Number.isFinite(range.low)?Math.max(0,Math.floor(range.low*factor)):null,high:Number.isFinite(range.high)?Math.ceil(range.high*factor):null,openWeekdays,holidayAdjusted:true};
}

const api={routineForecastForOpenWeekdays,routineCompleteWeeks,routineRecentForecast,averageCapsuleLayout,currentPeriodNowcast,periodBounds,smoothDemandSeries,shift,monday,londonDate,dateContext,validDate,coverageFromEntries,firstAppointmentDate,weeklyAllocationDay,currentWeekForecastBounds,completeWeeks,roles,renameRole};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.GPCorrectness=api;
})(typeof window!=='undefined'?window:globalThis);
