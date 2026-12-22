(function(){
'use strict';
// Read-only practice home. Uses imported records and slot mappings.
// Routine projections use recent, complete seven-day booking weeks.
const $=id=>document.getElementById(id);
const insightVersion='home-insights-v10';
const isoDay=(value)=>new Date(value+'T12:00:00Z');
const shift=(date,days)=>{const d=isoDay(date);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
const monday=date=>shift(date,-((isoDay(date).getUTCDay()+6)%7));
const fmtDate=date=>isoDay(date).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const fmtLong=date=>isoDay(date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const integer=value=>Math.round(value).toLocaleString('en-GB');
const percent=value=>(value>=0?'+':'')+Math.round(value)+'%';
const weight=row=>Number.isFinite(Number(row.count))?Math.max(0,Number(row.count)):0;
const appointmentCare=type=>{
 if(!type||!isDashboardToggleOption(type))return '';
 if(canonicalAppointmentCategoryFor(type).trim().toLowerCase()==='urgent care')return 'acute';
 return appointmentCalculationRole(type)==='routine'?'routine':'';
};
const careFor=slot=>appointmentCare(capacityUrgencyCategory(slot));
const allowed=row=>row&&!excludedSlotTypes.has(row.slot)&&careFor(row.slot);
const isExtraAppointmentType=type=>['extra','urgentextra'].includes(String(type).toLowerCase().replace(/[^a-z0-9]/g,''));
const clinicianGroup=row=>{
 const type=effectiveClinicianType(row.clinician)||'';
 return clinicianGroupAssignments[type]||'Unassigned';
};
const median=pairs=>{
 if(!pairs.length)return null;
 pairs.sort((a,b)=>a[0]-b[0]);
 const total=pairs.reduce((n,p)=>n+p[1],0);
 if(total<=0)return null;
 let n=0;for(const [v,count] of pairs){n+=count;if(n>=total/2)return v}
 return pairs.at(-1)[0];
};
const roundWeeks=value=>value.toFixed(1)+' weeks';
const waitDays=value=>value.toLocaleString('en-GB',{maximumFractionDigits:1})+(value===1?' day':' days');
const insightCopy=new WeakMap();
const insightCards={
 acute:['seasonalDemand','extraCapacity','unusedCapacity','forecastPeak'],
 routine:['routineDemand','waitingTimes','forwardAvailability','routineUnused']
};
function appendEmphasis(node,text,terms){
 const lower=text.toLowerCase();
 let offset=0;
 while(offset<text.length){
  let start=text.length,match='';
  for(const term of terms){
   const index=lower.indexOf(term.toLowerCase(),offset);
   if(index>=0&&(index<start||(index===start&&term.length>match.length))){
    start=index;match=term;
   }
  }
  node.append(document.createTextNode(text.slice(offset,start)));
  if(!match)break;
  const highlight=document.createElement('b');
  highlight.textContent=text.slice(start,start+match.length);
  node.append(highlight);
  offset=start+match.length;
 }
}
function setInsight(section,index,title,bullets,emphasis=[],labels={},options={}){
 const item=$('homePage')?.querySelectorAll('.iq-home-'+section+' .iq-home-insight')[index];
 if(!item)return;
 item.querySelector('strong').textContent=title;
 const details={key:insightCards[section][index],bullets:bullets.filter(Boolean),emphasis:emphasis.filter(Boolean),labels,...options};
 insightCopy.set(item,details);
 paintInsight(item,details);
}
function paintInsight(item,{bullets,emphasis,labels,priority,summary},generated){
 const urgent=priority==='Check today';
 if(urgent)generated=null;
 item.classList.toggle('iq-home-insight-urgent',urgent);
 const badge=item.querySelector('.iq-home-priority');
 badge.hidden=!priority;
 badge.dataset.priority=priority||'';
 badge.querySelector('svg').hidden=!urgent;
 badge.lastElementChild.textContent=priority||'';

 const caption=item.querySelector('.iq-home-insight-summary');
 caption.replaceChildren();
 appendEmphasis(caption,summary||bullets[0]||'',emphasis);
 const list=item.querySelector('.iq-home-insight-details ul');
 list.replaceChildren();
 for(const bullet of generated?.length?generated:bullets){
  const line=document.createElement('li');
  const text=generated?.length?bullet.replace(/\{([A-Za-z]+)\}/g,(_,key)=>labels[key]||''):bullet;
  appendEmphasis(line,text,emphasis);
  list.append(line);
 }
 const disclosure=item.querySelector('details');
 disclosure.hidden=!list.childElementCount;
 if(disclosure.hidden)disclosure.open=false;
}
const setOutlook=(section,text,detail)=>{
 const badge=$('homePage')?.querySelector('.iq-home-'+section+' .iq-home-outlook');
 if(!badge)return;
 badge.querySelector('strong').textContent=text;
 badge.querySelector('small').textContent=detail;
};
const signedTrend=(newValue,oldValue)=>{
 if(!(oldValue>0))return null;
 return (newValue/oldValue-1)*100;
};
function svgElement(tag,attrs={},text){
 const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [name,value] of Object.entries(attrs))node.setAttribute(name,String(value));
 if(text!==undefined)node.textContent=text;
 return node;
}
// Limit only the graph display; keep forecast and insight calculations unchanged.
function homeHistoryView(historyStart,presentMonday,series,mode){
 const shortStart=shift(presentMonday,-16*7);
 const viewStart=mode==='short'&&shortStart>historyStart?shortStart:historyStart;
 const offset=Math.max(0,Math.round((isoDay(viewStart)-isoDay(historyStart))/604800000));
 return {start:viewStart,series:series.map(item=>({...item,history:item.history.slice(offset),adjustedHistory:item.adjustedHistory.slice(offset)}))};
}
let homeHistorySelection=null,homeHistoryAccount;
function homeHistoryMode(){
 const account=window.gpChartPreferences?.account?.()||null;
 if(account!==homeHistoryAccount){homeHistoryAccount=account;homeHistorySelection=null;}
 return homeHistorySelection||(window.gpChartPreferences?.read()?.['home:historyRange']==='short'?'short':'long');
}
function setupHomeHistoryControl(){
 const root=$('homePage');if(!root)return;
 const mode=homeHistoryMode();
 root.querySelectorAll('[data-home-history]').forEach(button=>{
  button.setAttribute('aria-pressed',String(button.dataset.homeHistory===mode));
  if(button.dataset.historyBound)return;
  button.dataset.historyBound='1';
  button.addEventListener('click',()=>{
   homeHistorySelection=button.dataset.homeHistory;
   window.gpChartPreferences?.write('home:historyRange',homeHistorySelection);
   update();
  });
 });
}
function sharedAxis(series){
 let peak=0;
 for(const {history,forecast} of series){
  for(const value of history)if(Number.isFinite(value))peak=Math.max(peak,value);
  for(const row of forecast){
   for(const value of [row?.estimate,row?.low,row?.high,row?.bookingsSoFar?.observed])if(Number.isFinite(value))peak=Math.max(peak,value);
  }
 }
 const target=Math.max(1,peak*1.05/4);
 const magnitude=10**Math.floor(Math.log10(target));
 const step=[1,2,2.5,5,10].map(n=>n*magnitude).find(n=>n>=target);
 return {step,top:step*4};
}
let fitObserver;
const chartDrawers=new WeakMap();
const chartObserver=new ResizeObserver(entries=>{
 for(const {target,contentRect:{width,height}} of entries){
  if(width>0&&height>0)chartDrawers.get(target)?.(width,height);
 }
});
function fitOverviewCharts(){
 const home=$('homePage');
 const chart=home?.querySelector('.iq-home-chart-svg,.iq-home-chart-empty');
 if(!chart||home.classList.contains('hidden'))return;
 const stacked=window.matchMedia('(max-width:1050px)').matches;
 const bounds=home.getBoundingClientRect();
 const rows=stacked?2:1;
 const otherHeight=bounds.height-chart.getBoundingClientRect().height*rows;
 const available=window.innerHeight-bounds.top-window.scrollY-otherHeight-12;
 const height=Math.max(stacked?180:165,Math.floor(available/rows));
 const value=height+'px';
 if(home.style.getPropertyValue('--overview-chart-height')!==value)home.style.setProperty('--overview-chart-height',value);
}
function smoothForecastSegment([previousX,previousY],[x,y]){
 const bend=(x-previousX)*.38;
 // The centre and both edges use the same easing, keeping the bounds ordered.
 return 'C'+(previousX+bend)+' '+previousY+' '+(x-bend)+' '+y+' '+x+' '+y;
}
function smoothForecastPath(points,firstCommand='M'){
 return points.map((point,i)=>i===0?firstCommand+point.join(' '):smoothForecastSegment(points[i-1],point)).join(' ');
}
function drawForecastBand(svg,forecast,hasBand,xpos,ypos,colour,spacing,left,right,anchor){
 const draw=(rows,start)=>{
  if(!rows.length)return;
  const upper=rows.map(row=>[row.x,ypos(row.high)]);
  const lower=rows.map(row=>[row.x,ypos(row.low)]);
  if(rows.length===1&&!start){
   for(const edge of [upper,lower]){
    const [x,y]=edge[0];
    edge.splice(0,1,[Math.max(left,x-spacing/2),y],[Math.min(right,x+spacing/2),y]);
   }
  }
  const outer=start?[start,...upper]:upper;
  const d=smoothForecastPath(outer)+' '+smoothForecastPath(lower.reverse(),'L')+
   (start?' '+smoothForecastSegment(lower.at(-1),start):'')+' Z';
  const area=svgElement('path',{class:'iq-home-forecast-band',d,fill:colour,'fill-opacity':.23});
  area.append(svgElement('title',{},'Estimated 85% prediction interval'));
  svg.append(area);
 };
 let segment=[],start=anchor;
 forecast.forEach((row,i)=>{
  if(hasBand(row))segment.push({...row,x:xpos(i)});
  else{draw(segment,start);segment=[];start=null;}
 });
 draw(segment,start);
}
function renderChart(section,history,forecast,colour,axis,historyStart,adjustedHistory=history){
 const root=$('homePage')?.querySelector('.iq-home-'+section+' .iq-home-plot');if(!root)return;
 const previous=root.querySelector('.iq-home-chart-svg');
 if(previous)chartObserver.unobserve(previous);
 root.replaceChildren();
 if(!history.some(Number.isFinite)&&!forecast.some(item=>Number.isFinite(item?.estimate)||Number.isFinite(item?.bookingsSoFar?.observed))){
  const empty=document.createElement('p');empty.className='iq-home-chart-empty';
  empty.textContent='No booked appointment data for this chart range.';
  root.append(empty);return;
 }
 const observed=adjustedHistory.filter(Number.isFinite);
 const average=observed.length?observed.reduce((sum,value)=>sum+value,0)/observed.length:null;
 const hasBand=row=>Number.isFinite(row?.estimate)&&Number.isFinite(row.low)&&Number.isFinite(row.high);
 const averageLabel=average===null?'':' Historical weekly average: '+integer(average)+' bookings.';
 const forecastLabel=section==='acute'?' Forecast values are recommended urgent slots.':'';
 const svg=svgElement('svg',{class:'iq-home-chart-svg',role:'img','aria-label':(section==='acute'?'Acute':'Routine')+' weekly appointments. '+history.length+' complete weeks, this week and four weeks ahead. Shared scale from zero to '+integer(axis.top)+' appointments.'+averageLabel+forecastLabel+(forecast[0]?.bookingsSoFar?' This week has '+integer(forecast[0].bookingsSoFar.rawObserved)+' bookings so far.':'')+(forecast.some(hasBand)?' Shading shows the estimated 85% prediction interval.':'')});
 const averagePill=average===null?null:document.createElement('span');
 if(averagePill){
  averagePill.className='demand-average-pill';
  averagePill.textContent='Average '+integer(average);
  averagePill.style.color=colour;
  averagePill.setAttribute('aria-hidden','true');
 }
 let lastWidth=0,lastHeight=0;
 const draw=(width,height)=>{
 width=Math.round(width);height=Math.round(height);
 if(width===lastWidth&&height===lastHeight)return;
 lastWidth=width;lastHeight=height;
 svg.setAttribute('viewBox','0 0 '+width+' '+height);
 svg.replaceChildren();
 const left=width<440?42:52,right=width-16,bottom=height-53,top=12;
 // Use calendar spacing even when the latest uploaded booking week is older.
 const firstForecast=Math.round((isoDay(forecast[0].weekStart)-isoDay(historyStart))/604800000);
 const spacing=(right-left)/(firstForecast+forecast.length-1);
 const xpos=i=>left+i*spacing;
 const ypos=v=>bottom-Math.min(1,Math.max(0,v/axis.top))*(bottom-top);
 const axisNumber=new Intl.NumberFormat('en-GB',{maximumFractionDigits:1});
 for(let tick=0;tick<=4;tick++){
  const value=tick*axis.step,y=ypos(value);
  svg.append(svgElement('line',{x1:left,y1:y,x2:right,y2:y,stroke:'#d9e5ef','stroke-width':tick===0?1.5:1}));
  svg.append(svgElement('text',{x:left-8,y:y+4,'text-anchor':'end',fill:'#2f526e','font-size':12,'font-family':'Arial, sans-serif'},axisNumber.format(value)));
 }
 const anchorIndex=history.findLastIndex(Number.isFinite);
 const anchor=anchorIndex!==firstForecast-1||anchorIndex<0?null:[xpos(anchorIndex),ypos(history[anchorIndex])];
 drawForecastBand(svg,forecast,hasBand,i=>xpos(firstForecast+i),ypos,colour,spacing,left,right,anchor);
 const divider=xpos(firstForecast);
 svg.append(svgElement('line',{x1:divider,y1:top,x2:divider,y2:bottom,stroke:'#8baec5','stroke-width':1.5,'stroke-dasharray':'4 5'}));
 if(average!==null){
  const y=ypos(average);
  const line=svgElement('line',{class:'iq-home-average-line',x1:left,y1:y,x2:right,y2:y,stroke:'color-mix(in srgb, '+colour+' 55%, white)','stroke-width':1.5,'stroke-dasharray':'1 5','stroke-linecap':'round'});
  line.append(svgElement('title',{},'Historical weekly average: '+integer(average)+' bookings'));
  svg.append(line);
  const plotBounds=root.getBoundingClientRect(),chartBounds=svg.getBoundingClientRect();
  averagePill.style.left=(chartBounds.left-plotBounds.left-root.clientLeft+left+10)+'px';
  averagePill.style.top=(chartBounds.top-plotBounds.top-root.clientTop+y)+'px';
 }
 const drawTrend=(points,{projection=false}={})=>{
  if(points.length<2)return;
  const groups=GPChartZero.segments(points.map(point=>bottom-point[1]));
  if(groups.length>1){for(const group of groups)drawTrend(group.map(i=>points[i]),{projection});return;}
  const path=projection?smoothForecastPath(points):points.map(([x,y],i)=>{
   if(i===0)return 'M'+x+' '+y;
   const [previousX,previousY]=points[i-1],gap=x-previousX;
   if(gap<=spacing*1.5)return 'L'+x+' '+y;
   // Ease across skipped weeks without adding markers or values at those dates.
   return 'C'+(previousX+gap/3)+' '+previousY+' '+(x-gap/3)+' '+y+' '+x+' '+y;
  }).join(' ');
  const attrs={d:path,fill:'none',stroke:colour,'stroke-width':projection?1.7:3,'stroke-linecap':'round','stroke-linejoin':'round'};
  if(projection)attrs['stroke-dasharray']='0.5 4';
  svg.append(svgElement('path',attrs));
 };
 const historyPoints=history.flatMap((value,i)=>Number.isFinite(value)?[[xpos(i),ypos(value)]]:[]);
 const current=Number.isFinite(forecast[0]?.estimate)?[xpos(firstForecast),ypos(forecast[0].estimate)]:null;
 const lastActual=historyPoints.slice(-1);
 drawTrend(historyPoints);
 const future=forecast.slice(1).flatMap((row,i)=>Number.isFinite(row?.estimate)?[[xpos(firstForecast+i+1),ypos(row.estimate)]]:[]);
 const start=anchor?lastActual:[];
 if(current)start.push(current);
 drawTrend(start.concat(future),{projection:true});
 const monthLabel=new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'});
 const label=(x,y,text)=>svg.append(svgElement('text',{x,y,'text-anchor':'middle',fill:'#2f526e','font-size':11,'font-family':'Arial, sans-serif'},text));
 const years=new Map();
 let lastMonth='',lastLabelX=-Infinity;
 for(let i=0;i<firstForecast+forecast.length;i++){
  const date=shift(historyStart,i*7),x=xpos(i),month=date.slice(0,7),year=date.slice(0,4);
  if(!years.has(year))years.set(year,[x,x]);
  years.get(year)[1]=x;
  if(month!==lastMonth){
   const monthIndex=Number(date.slice(5,7))-1;
   if(i===0||(monthIndex%(width<440?3:2)===0&&x-lastLabelX>=36)){
    label(x,bottom+20,monthLabel.format(isoDay(date)));
    lastLabelX=x;
   }
   lastMonth=month;
  }
  const isCurrent=i===firstForecast;
  const value=isCurrent?forecast[0]?.estimate:history[i];
  if(!Number.isFinite(value))continue;
  const dot=svgElement('circle',{cx:x,cy:ypos(value),r:2.5,fill:colour,stroke:'#fff','stroke-width':.65});
  const description=isCurrent?(section==='acute'?' recommended slots':' predicted bookings'):i===anchorIndex?' actual bookings':' smoothed bookings';
  dot.append(svgElement('title',{},fmtLong(date)+': '+integer(value)+description));
  svg.append(dot);
 }
 for(const [year,[from,to]] of years){
  const a=Math.max(left,from-spacing/2),b=Math.min(right,to+spacing/2);
  if(b-a<27)continue;
  svg.append(svgElement('line',{x1:a+2,y1:bottom+29,x2:b-2,y2:bottom+29,stroke:'#bacbd9','stroke-width':1}));
  label((a+b)/2,bottom+45,year);
 }
 forecast.forEach((row,i)=>{
  if(!Number.isFinite(row.estimate)&&!row.bookingsSoFar)return;
  const x=xpos(firstForecast+i);
  const actual=row.bookingsSoFar;
  if(actual)svg.append(svgElement('circle',{class:'iq-home-bookings-so-far',cx:x,cy:ypos(actual.observed),r:4,fill:'#fff',stroke:colour,'stroke-width':1.5}));
  const leftEdge=Math.max(left,x-spacing/2),rightEdge=Math.min(right,x+spacing/2);
  const hit=svgElement('rect',{x:leftEdge,y:top,width:rightEdge-leftEdge,height:bottom-top,fill:'transparent'});
  const interval=hasBand(row)?' (85% prediction interval '+integer(row.low)+' to '+integer(row.high)+')':'';
  const soFar=actual?' · '+integer(actual.rawObserved)+' bookings so far · Report: '+actual.asOfLabel:'';
  let detail=Number.isFinite(row.estimate)?integer(row.estimate)+(section==='acute'?' recommended slots':row.nowcast?' projected bookings':' predicted bookings')+interval:'Forecast unavailable';
  if(section==='routine'&&!row.nowcast&&Number.isFinite(row.estimate))detail+=' · Recent-weighted, non-seasonal forecast; includes weekend bookings';
  if(section==='routine'&&row.holidayAdjusted)detail+=' · Adjusted for '+row.openWeekdays+' of 5 weekdays open, excluding England and Wales bank holidays. Actual opening and holiday demand may differ.';
  hit.append(svgElement('title',{},(i===0?'This week, ':'')+fmtLong(row.weekStart)+': '+detail+soFar));
  svg.append(hit);
 });
 };
 chartDrawers.set(svg,draw);
 root.append(svg);
 if(averagePill)root.append(averagePill);
 chartObserver.observe(svg);
}
let aiState=null;
function renderSavedInsights(state,row=state.saved){
 const cards=Object.values(insightCards).flat();
 if(!row||row.snapshot!==state.snapshot||!cards.every(key=>Array.isArray(row.bullets?.[key])&&
  row.bullets[key].length<=3&&row.bullets[key].every(line=>typeof line==='string')))return false;
 for(const item of document.querySelectorAll('#homePage .iq-home-insight')){
  const details=insightCopy.get(item);
  if(details?.key&&!['seasonalDemand','forecastPeak'].includes(details.key))paintInsight(item,details,row.bullets[details.key]);
 }
 return true;
}
function showAiInsights(home,period,metrics){
 const button=$('iqRegenerateInsights'),status=$('iqInsightStatus');
 const bridge=window.parent===window?null:window.parent.DarwinAnalytics;
 if(!bridge?.readHomeInsights||Object.values(metrics).every(value=>value===null)){
  aiState=null;button.hidden=true;status.textContent='';
  return;
 }
 button.hidden=!bridge.manage;
 const signature=JSON.stringify([period,Object.entries(metrics).sort(([a],[b])=>a<b?-1:a>b?1:0),insightVersion]);
 if(aiState?.bridge===bridge&&aiState.signature===signature){
  renderSavedInsights(aiState);
  return;
 }
 const state={bridge,signature,snapshot:null,saved:null,busy:false};
 aiState=state;
 button.disabled=true;
 status.textContent='';
 const timeLabel=row=>{
  const time=new Date(row?.generated_at);
  return row?.generated_at&&Number.isFinite(time.valueOf())
   ? ' · '+new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'medium',timeZone:'Europe/London'}).format(time)
   : '';
 };
 const visibleCopy=()=>Array.from(home.querySelectorAll('.iq-home-insight-details li'),node=>node.textContent).join('\n');
 void (async()=>{
  try{
   const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature));
   state.snapshot=[...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');
   state.saved=await bridge.readHomeInsights();
   if(aiState===state&&renderSavedInsights(state)){
    status.textContent='AI insights last generated'+timeLabel(state.saved);
   }
  }catch{
   if(aiState===state&&bridge.manage)status.textContent='Saved AI insights could not be loaded.';
  }finally{
   if(aiState===state)button.disabled=!state.snapshot;
  }
 })();
 button.onclick=async()=>{
  if(aiState!==state||state.busy||!state.snapshot)return;
  state.busy=true;button.disabled=true;status.textContent='Generating insights…';
  try{
   const row=await bridge.regenerateHomeInsights(period,metrics,insightVersion);
   if(aiState!==state)return;
   const before=visibleCopy();
   if(!renderSavedInsights(state,row))throw Error('The response did not match the current dashboard figures. Try regenerating again.');
   if(row.fallback){state.saved=row;status.textContent='AI wording could not be verified. Showing insights calculated from the dashboard figures.';return;}
   state.saved=row;
   status.textContent=(visibleCopy()===before?'AI insights regenerated. The wording is unchanged.':'AI insights updated.')+timeLabel(row);
  }catch(error){
   if(aiState===state)status.textContent=error.message||'AI insights could not be generated.';
  }finally{
   state.busy=false;
   if(aiState===state)button.disabled=false;
  }
 };
}

const reportableCount=n=>n>=10?Math.round(n):null;
const reportableChange=(change,first,second)=>Number.isFinite(change)&&first>=30&&second>=30?Math.round(change):null;
const describeChange=n=>Math.abs(n)+'% '+(n>0?'more':'fewer');
const addCount=(map,key,n)=>map.set(key,(map.get(key)||0)+n);
const largestGroup=map=>[...map].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]||[];
const hasGroup=group=>Boolean(group)&&!/^(unassigned|uncategorised|unknown)$/i.test(group);
const showGroup=(group,n,total)=>hasGroup(group)&&n>=10&&(total===n||total-n>=10);
function mappedConsultMode(row){
 const mode=consultAssignments[row.slot];
 return mode&&consultCategoryNames.includes(mode)?mode:'';
}
function routineSegment(row){
 const group=clinicianGroup(row),mode=mappedConsultMode(row);
 return hasGroup(group)&&mode?JSON.stringify([group,mode]):'';
}
// Compare four-week periods only where dated Slot Reports cover every working week.
function capacityComparisons(weeklyCounts,current,latestWeek,coveredWeeks){
 const none={year:null,average:null,previous:null};
 if(current===null)return none;
 const periodTotal=end=>{
  const weeks=Array.from({length:4},(_,i)=>shift(end,-7*i));
  return weeks.every(week=>coveredWeeks.has(week))
   ?weeks.reduce((sum,week)=>sum+(weeklyCounts.get(week)||0),0):null;
 };
 if(periodTotal(latestWeek)===null)return none;
 const history=Array.from({length:13},(_,i)=>periodTotal(shift(latestWeek,-28*(i+1))));
 const available=history.filter(value=>value!==null);
 const average=available.length>=10?available.reduce((sum,value)=>sum+value,0)/available.length:null;
 const change=baseline=>baseline>=10?Math.round(signedTrend(current,baseline)):null;
 return {year:change(history.at(-1)),average:change(average),previous:change(history[0])};
}

function reportableShare(part,total){
 if(part===null||total<=0||total-part<10)return null;
 return Math.round(1000*part/total)/10||null;
}

function capacityComparisonLine(comparison){
 const benchmarks=[
  [comparison.year,'the weekly average for the same period last year'],
  [comparison.average,'the weekly average over the preceding year'],
  [comparison.previous,'the weekly average for the preceding four weeks']
 ];
 const match=benchmarks.find(([value])=>value!==null);
 if(!match)return '';
 const [value,label]=match;
 return value===0?'The recent weekly average was in line with '+label+'.':
  'We averaged '+describeChange(value)+' slots per week than '+label+'.';
}
function renderCare(section,options,metrics){
 const {history,adjustedHistory,forecast,groups,bookingMap,latestCompleteWeek,today,axis,historyStart,holidayWeeks,peakForecast,coveredCapacityWeeks,viewHistory,viewAdjustedHistory,viewStart,forecastIssue}=options;
 const currentFour=adjustedHistory.slice(-4).filter((_,i)=>!holidayWeeks.has(shift(latestCompleteWeek,(i-3)*7)));
 const recentMean=currentFour.length>=2&&currentFour.every(Number.isFinite)?currentFour.reduce((a,b)=>a+b,0)/currentFour.length:null;
 const regularForecast=forecast.slice(1);
 const predicted=regularForecast.filter(row=>Number.isFinite(row.estimate));
 const completeForecast=predicted.length>0&&predicted.length===regularForecast.length;
 const meanForecast=completeForecast?predicted.reduce((a,b)=>a+b.estimate,0)/predicted.length:null;
 const change=recentMean!==null&&meanForecast!==null?signedTrend(meanForecast,recentMean):null;
 setOutlook(section,change!==null?percent(change):'—',change===null?(forecastIssue||'Comparison unavailable'):'Next 4 weeks vs last 4 weeks');
 renderChart(section,viewHistory,forecast,section==='acute'?'#f03265':'#0b9c7f',axis,viewStart,viewAdjustedHistory);
 const sumWeeks=weeks=>weeks.reduce((sum,w)=>sum+(bookingMap.get(w)||0),0);
 const currentWeeks=Array.from({length:4},(_,i)=>shift(latestCompleteWeek,-(3-i)*7));
 const previousWeeks=currentWeeks.map(w=>shift(w,-28));
 const lastYearWeeks=currentWeeks.map(w=>shift(w,-364));
 const observedAverage=weeks=>{
  const reported=weeks.filter(week=>bookingMap.has(week));
  return reported.length>=3?sumWeeks(reported)/reported.length:null;
 };
 const currentAverage=observedAverage(currentWeeks);
 const yearAverage=observedAverage(lastYearWeeks);
 const previousAverage=observedAverage(previousWeeks);
 const yoy=currentAverage!==null?signedTrend(currentAverage,yearAverage):null;
 const previous=currentAverage!==null?signedTrend(currentAverage,previousAverage):null;
 const recentTotal=sumWeeks(currentWeeks);
 const seasonalTotals=[364,728,1092].map(days=>currentWeeks.map(w=>shift(w,-days)))
  .filter(weeks=>weeks.every(w=>bookingMap.has(w))&&sumWeeks(weeks)>=30).map(sumWeeks);
 const fourComplete=currentWeeks.every(w=>bookingMap.has(w));
 let seasonPosition='',seasonIndex=null;
 if(fourComplete&&recentTotal>=30&&seasonalTotals.length>=2){
  const position=recentTotal<Math.min(...seasonalTotals)?'Below':recentTotal>Math.max(...seasonalTotals)?'Above':'Within';
  seasonPosition=position.toLowerCase()+' the usual range';
  seasonIndex={Below:-1,Within:0,Above:1}[position];
 }
 const seasonDetail=seasonPosition?'Recent bookings were '+seasonPosition+' for this time of year.':'';
 const start=currentWeeks[0],end=shift(latestCompleteWeek,6);
 const clock=capacitySnapshotClock();
 const missed=new Map(),extras=new Map(),future=new Map(),futureObserved=new Set(),bookedBySegment=new Map();
 const missedByWeek=new Map(),extrasByWeek=new Map();
 let bookedCapacity=0;
 const todayClock=dayView2LondonClock();
 for(const row of availabilityRecords){
  if(row.source==='signposting'||!allowed(row)||careFor(row.slot)!==section||!row.date)continue;
  const status=String(row.availability).toLowerCase();
  const n=weight(row);if(!n)continue;
  const inCurrent=row.date>=start&&row.date<=end;
  if(inCurrent&&status==='booked')bookedCapacity+=n;
  const isExtra=section==='acute'&&status==='booked'&&isExtraAppointmentType(capacityUrgencyCategory(row.slot));
  const isUnused=status==='available'&&isMissedAvailableSlot(row,clock);
  if(isExtra||isUnused){
   const week=monday(row.date);
   if(isExtra){
    if(inCurrent)addCount(extras,clinicianGroup(row),n);
    if(coveredCapacityWeeks.has(week))addCount(extrasByWeek,week,n);
   }
   if(isUnused){
    if(inCurrent)addCount(missed,clinicianGroup(row),n);
    if(coveredCapacityWeeks.has(week))addCount(missedByWeek,week,n);
   }
  }
  if(section==='routine'&&(row.date>today||(row.date===today&&Number.isFinite(row.minute)&&row.minute>=todayClock.minute))){
   const segment=routineSegment(row);
   if(segment){futureObserved.add(segment);if(status==='available')addCount(future,segment,n);}
  }
 }
 const unusedTotal=[...missed.values()].reduce((total,n)=>total+n,0);
 const unused=clock?reportableCount(unusedTotal):null;
 const [topMissed,topCount]=largestGroup(missed);
 // Showing the overall and group counts together can disclose a small remainder.
 const hotspot=unused!==null&&showGroup(topMissed,topCount,unusedTotal);
 const unusedContext=hotspot?topMissed+' had the most ('+integer(topCount)+').':'';
 const unusedEmphasis=[unused===null?'':integer(unused)+' slots',hotspot?topMissed:'',hotspot?'('+integer(topCount)+')':''];
 const unusedComparison=capacityComparisons(missedByWeek,unused,latestCompleteWeek,coveredCapacityWeeks);
 const unusedShare=reportableShare(unused,bookedCapacity+unusedTotal);
 const unusedBullets=unused===null?[clock?'No unused slots to report for the last four weeks.':'A dated Slot Report is needed.']:[
  integer(unused)+' slots went unused over the last four weeks.',
  capacityComparisonLine(unusedComparison)||(unusedShare===null?'':unusedShare+'% of slots with a booked or unused outcome went unused.'),
  unusedContext
 ];
 const yearChange=reportableChange(yoy,recentTotal,sumWeeks(lastYearWeeks));
 const yearDetail=yearChange===null?null:yearChange===0?'Our recent weekly average was similar to the average for the same period last year.':
  'Weekly bookings averaged '+describeChange(yearChange)+' than in the same period last year.';
 const seasonalComparison=yearDetail||seasonDetail;
 const recentWeeks=adjustedHistory.slice(-8).filter(Number.isFinite);
 const low=Math.min(...recentWeeks),high=Math.max(...recentWeeks);
 const variation=recentWeeks.length>=4&&low>=30?Math.round((high/low-1)*100):null;
 if(section==='acute'){
  metrics.forecast=reportableChange(change,recentMean,meanForecast);
  metrics.acuteYear=yearChange;
  metrics.acuteTrend=reportableChange(previous,recentTotal,sumWeeks(previousWeeks));
  metrics.acuteSeason=yearChange===null?seasonIndex:null;
  metrics.acuteVariation=variation;
  const forecastDetail=metrics.forecast===null?'There’s too little data for a four-week comparison.':
   metrics.forecast===0?'Recommended urgent slots over the next four weeks are close to the recent booking average.':
   'The forecast recommends '+describeChange(metrics.forecast)+' urgent slots over the next four weeks than the recent booking average.';
  setInsight('acute',0,'Seasonal demand',[forecastDetail,seasonalComparison],
   [seasonPosition,metrics.forecast?describeChange(metrics.forecast):'',yearChange?describeChange(yearChange):'']);
  const extra=[...extras.values()].reduce((total,n)=>total+n,0);
  const [topExtra,extraCount]=largestGroup(extras);
  metrics.extra=reportableCount(extra);
  const extraComparison=capacityComparisons(extrasByWeek,metrics.extra,latestCompleteWeek,coveredCapacityWeeks);
  metrics.extraShare=reportableShare(metrics.extra,bookedCapacity);
  metrics.extraYear=extraComparison.year;
  metrics.extraAverage=extraComparison.average;
  metrics.extraPrevious=extraComparison.previous;
  const extraGroup=showGroup(topExtra,extraCount,extra);
  metrics.extraGroupCount=extraGroup?Math.round(extraCount):null;
  const extraBullets=metrics.extra===null?[groups.some(isExtraAppointmentType)?'No Extra bookings to report for the last four weeks.':'Map Extra slots under Urgent Care in Slot Settings.']:[
   integer(extra)+' urgent Extra slots were booked in the last four weeks.',
   capacityComparisonLine(extraComparison)||(metrics.extraShare===null?'':metrics.extraShare+'% of booked urgent slots were Extra slots.'),
   extraGroup?topExtra+' booked the most ('+integer(extraCount)+').':''
  ];
  setInsight('acute',1,'Extra capacity',extraBullets,[metrics.extra===null?'':integer(extra)+' urgent Extra slots',extraGroup?topExtra:''],{extraGroup:extraGroup?topExtra:''});
  metrics.unused=unused;
  metrics.unusedShare=unusedShare;
  metrics.unusedYear=unusedComparison.year;
  metrics.unusedAverage=unusedComparison.average;
  metrics.unusedPrevious=unusedComparison.previous;
  metrics.unusedGroupCount=hotspot?Math.round(topCount):null;
  setInsight('acute',2,'Unused capacity',unusedBullets,unusedEmphasis,{unusedGroup:hotspot?topMissed:''});
  const peak=peakForecast.reduce((highest,row)=>
   Number.isFinite(row.estimate)&&(!highest||row.estimate>highest.estimate)?row:highest,null);
  metrics.peak=peak?reportableCount(peak.estimate):null;
  metrics.peakChange=metrics.peak===null?null:reportableChange(signedTrend(peak.estimate,recentMean),peak.estimate,recentMean);
  const peakDate=peak?fmtDate(peak.weekStart):'';
  setInsight('acute',3,'Peak demand',metrics.peak===null?['There’s too little data to pick the busiest week.']:[
   'The highest weekly total in Urgent Forecast → Predictions is for the week of '+peakDate+'.',
   'The forecast recommends '+integer(metrics.peak)+' urgent slots that week.',
   metrics.peakChange?'That’s '+describeChange(metrics.peakChange)+' than a recent week on average.':
    metrics.peakChange===0?'That’s close to the recent weekly average.':''
  ],[peakDate,metrics.peak===null?'':integer(metrics.peak)+' urgent slots',metrics.peakChange?describeChange(metrics.peakChange):''],{peakWeek:peakDate},{
   priority:metrics.peakChange>=10?'Plan ahead':'',
   summary:metrics.peak===null?'':integer(metrics.peak)+' urgent slots recommended for the week of '+peakDate+'.'
  });
 }else{
  metrics.routineTrend=reportableChange(previous,recentTotal,sumWeeks(previousWeeks));
  metrics.routineYear=yearChange;
  metrics.routineForecast=reportableChange(change,recentMean,meanForecast);
  metrics.routineSeason=yearChange===null?seasonIndex:null;
  metrics.routineVariation=variation;
  const recent=metrics.routineTrend===null?'There’s too little data to compare with the previous four weeks.':
   metrics.routineTrend===0?'Average weekly routine bookings held steady across the two four-week periods.':
   'We averaged '+describeChange(metrics.routineTrend)+' bookings per week in the last four weeks than in the four before.';
  setInsight('routine',0,'Demand trend',[recent,seasonalComparison],
   [seasonPosition,metrics.routineTrend?describeChange(metrics.routineTrend):'',yearChange?describeChange(yearChange):'']);
  const recentStart=shift(today,-28),previousStart=shift(today,-56);
  const now=[],before=[],waitSegments=new Map();
  let nowCount=0,beforeCount=0;
  for(const row of waitingTrendRecords){
   if(!allowed(row)||careFor(row.slot)!=='routine'||!row.appointmentDate||row.appointmentDate>=today||row.appointmentDate<previousStart||!Number.isFinite(row.leadMinutes)||row.leadMinutes<0)continue;
   const n=weight(row);if(!n)continue;
   // Keep the existing overall comparison for appointments booked at least a day ahead.
   if(row.leadMinutes>=1440){
    const weeks=row.leadMinutes/10080;
    if(row.appointmentDate>=recentStart){now.push([weeks,n]);nowCount+=n}
    else{before.push([weeks,n]);beforeCount+=n}
   }
   if(row.appointmentDate<recentStart)continue;
   const type=clinicianGroup(row);
   const mode=mappedConsultMode(row);
   if(!hasGroup(type)||!mode)continue;
   const key=JSON.stringify([type,mode]);
   if(!waitSegments.has(key))waitSegments.set(key,{label:type+' ('+mode+')',values:[],count:0});
   const segment=waitSegments.get(key);
   segment.values.push([row.leadMinutes/1440,n]);
   segment.count+=n;
  }
  const latest=nowCount>=30?median(now):null,older=beforeCount>=30?median(before):null;
  metrics.wait=latest===null?null:Math.round(latest*10)/10;
  metrics.priorWait=latest===null||older===null?null:Math.round(older*10)/10;
  const reportable=[...waitSegments.values()].filter(segment=>segment.count>=30)
   .map(segment=>({label:segment.label,days:Math.round(median(segment.values)*10)/10}))
   .sort((a,b)=>a.days-b.days||a.label.localeCompare(b.label));
  const shortest=reportable[0],longest=reportable.at(-1);
  const middleGroups=reportable.filter(segment=>segment.days>shortest.days&&segment.days<longest.days);
  const middle=middleGroups[Math.floor(middleGroups.length/2)];
  let waitBullets=['There’s too little data to compare waits by clinician type and appointment mode.'];
  const waitEmphasis=[];
  if(reportable.length>=2){
   const gap=Math.round((longest.days-shortest.days)*10)/10;
   if(gap>0){
    waitBullets=[
     'In the last 28 days, '+longest.label+' had the longest median wait at '+waitDays(longest.days)+'.',
     shortest.label+' had the shortest median wait at '+waitDays(shortest.days)+'.',
     middle?middle.label+' sat between them at '+waitDays(middle.days)+'.':'The gap between those median waits was '+waitDays(gap)+'.'
    ];
    waitEmphasis.push(waitDays(longest.days),waitDays(shortest.days),waitDays(gap),middle?waitDays(middle.days):'');
   }else{
    waitBullets=['The median wait was about '+waitDays(shortest.days)+' across the groups we could compare.',
     'That’s based on the last 28 days.'];
    waitEmphasis.push(waitDays(shortest.days));
   }
  }else if(metrics.wait!==null){
   waitBullets.unshift('The median wait was '+roundWeeks(metrics.wait)+' for appointments booked at least a day ahead.');
   waitEmphasis.push(roundWeeks(metrics.wait));
   if(metrics.priorWait!==null)waitBullets.push('It was '+roundWeeks(metrics.priorWait)+' in the previous 28 days.');
  }
  const hasWaitRange=reportable.length>=2&&longest.days>shortest.days;
  metrics.longWait=hasWaitRange?longest.days:null;
  metrics.shortWait=hasWaitRange?shortest.days:null;
  metrics.waitGap=hasWaitRange?Math.round((longest.days-shortest.days)*10)/10:null;
  metrics.middleWait=middle?.days??null;
  setInsight('routine',1,'Waiting times',waitBullets,waitEmphasis,
   {longestGroup:hasWaitRange?longest.label:'',shortestGroup:hasWaitRange?shortest.label:'',middleGroup:middle?.label||''},{
    priority:(reportable.some(segment=>segment.days>=28)||(latest!==null&&(latest>=4||(older!==null&&latest-older>=1))))?'Review this week':'',
    summary:hasWaitRange?waitDays(longest.days)+' median wait for '+longest.label+'.':''
   });
  for(const row of records){
   if(!allowed(row)||careFor(row.slot)!=='routine'||!row.bookedDay||row.bookedDay<start||row.bookedDay>end)continue;
   const segment=routineSegment(row);
   if(segment)addCount(bookedBySegment,segment,weight(row));
  }
  const risks=[];
  if(fourComplete&&clock){
   for(const segment of futureObserved){
    const slots=future.get(segment)||0,booked=bookedBySegment.get(segment)||0;
    if(booked>=30)risks.push({segment,slots,booked,cover:4*slots/booked});
   }
  }
  risks.sort((a,b)=>a.cover-b.cover||b.booked-a.booked||a.segment.localeCompare(b.segment));
  const risk=risks[0];
  metrics.riskSlots=risk?reportableCount(risk.slots):null;
  const [group,mode]=risk?JSON.parse(risk.segment):[];
  metrics.riskCoverDays=risk&&risk.slots>=10&&risk.cover<1?Math.max(.1,Math.round(risk.cover*70)/10):null;
  metrics.riskCover=risk&&risk.slots>=10&&risk.cover>=1?Math.round(risk.cover*10)/10:null;
  const coverLabel=metrics.riskCoverDays!==null?waitDays(metrics.riskCoverDays):metrics.riskCover!==null?roundWeeks(metrics.riskCover):'';
  const segmentLabel=risk?group+' ('+mode+')':'';
  const urgent=!!risk&&(risk.slots<10||risk.cover*7<1);
  const riskBullets=!risk?['There’s too little data to see which slots may run out first.']:risk.slots<10?[
   segmentLabel+' has fewer than 10 open slots in the available report.',
   'This is a commonly booked appointment type and may need attention.'
  ]:[segmentLabel+' has the least cover, with '+integer(risk.slots)+' slots open.',
   'That’s about '+coverLabel+' at the recent booking pace if no more slots are released.'];
  setInsight('routine',2,'Forward availability',riskBullets,
   risk?[segmentLabel,coverLabel,risk.slots>=10?integer(risk.slots)+' slots':'fewer than 10']:[],{riskGroup:segmentLabel},{
    priority:urgent?'Check today':'',
    summary:risk&&risk.slots>=10?segmentLabel+' has about '+coverLabel+' of cover ('+integer(risk.slots)+' slots open).':''
   });
  metrics.routineUnused=unused;
  metrics.routineUnusedShare=unusedShare;
  metrics.routineUnusedYear=unusedComparison.year;
  metrics.routineUnusedAverage=unusedComparison.average;
  metrics.routineUnusedPrevious=unusedComparison.previous;
  metrics.routineUnusedGroupCount=hotspot?Math.round(topCount):null;
  setInsight('routine',3,'Unused capacity',unusedBullets,unusedEmphasis,{routineUnusedGroup:hotspot?topMissed:''});
 }
}
function currentCareWeek(care,date,slots,adjustCount,holidayWeeks,holidayDates,coverage,firstAppointment,urgentForecast){
 if(!Number.isFinite(capacityCSVLatestModified))return null;
 const snapshot=new Date(Math.min(Date.now(),capacityCSVLatestModified));
 // Use the entire validated appointment-report history for the current-week
 // booking-pace baseline, not an arbitrary 750-day cutoff.
 const clock=dayView2LondonClock(snapshot);
 const oldest=firstAppointment;
 const acute=care==='acute';
 const groups=new Set(urgentForecast?.groups);
 const included=row=>row.bookedDay>=oldest&&!excludedSlotTypes.has(row.slot)&&careFor(row.slot)===care&&
  (acute?groups.has(capacityUrgencyCategory(row.slot))&&locumMatches(row,'dailyForecastPage')&&[1,2,3,4,5].includes(isoDay(row.bookedDay).getUTCDay()):locumMatches(row,'homePage'));
 const asOfLabel=snapshot.toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'});
 if(acute){
  const start=monday(date);
  if(clock.date<start)return null;
  let observed=0,rawObserved=0;
  for(const row of slots){
   if(row.bookedDay<start||row.bookedDay>clock.date||!included(row))continue;
   const count=weight(row);
   rawObserved+=count;
   observed+=adjustCount(row.bookedDay,count);
  }
  return {observed,rawObserved,asOfLabel};
 }
 const daily=new Map(),timed=[];
 for(const row of slots){
  if(!included(row))continue;
  const day=row.bookedDay,count=weight(row);
  const entry=daily.get(day)??{date:day,count:0,rawCount:0};
  entry.count+=adjustCount(day,count);
  entry.rawCount+=count;
  daily.set(day,entry);
 }
 for(const row of bookingTimeRecords){
  if(!included(row))continue;
  timed.push({date:row.bookedDay,minute:row.minute,count:adjustCount(row.bookedDay,weight(row))});
 }
 const projection=GPCorrectness.currentPeriodNowcast({
  mode:'week',currentDate:date,clock,daily:[...daily.values()],timed,coverage,excludedPeriods:[...holidayWeeks],closedDates:holidayDates,predictionCoverage:.85
 });
 if(!Number.isFinite(projection.rawObserved))return null;
 return {...projection,asOfLabel};
}
let rendering=false;
function update(){
 const home=$('homePage');if(!home||home.classList.contains('hidden')||rendering)return;
 setupHomeHistoryControl();
 rendering=true;
 try{
  if(!fitObserver){
   fitObserver=new ResizeObserver(fitOverviewCharts);
   fitObserver.observe(home);
   window.addEventListener('resize',fitOverviewCharts);
  }
  const coverage=slotReportCoverage;
  const firstAppointment=GPCorrectness.firstAppointmentDate(coverage);
  const all=firstAppointment?historicalBookingRecords().filter(row=>row.bookedDay>=firstAppointment):[];
  const date=typeof todayLondon==='string'?todayLondon:new Date().toISOString().slice(0,10);
  if(!all.length){
   showAiInsights(home,date,{});
   for(const care of ['acute','routine']){
    setOutlook(care,'—','No appointment data');
    renderChart(care,[],[],care==='acute'?'#f03265':'#0b9c7f');
    for(const card of home.querySelectorAll('.iq-home-'+care+' .iq-home-insight')){
     insightCopy.delete(card);
     paintInsight(card,{bullets:[],emphasis:[],summary:'Upload appointment reports to see this insight.'});
    }
   }
   return;
  }
  const availableDays=all.map(r=>r.bookedDay).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<date).sort();
  const earliestBooked=availableDays[0];
  if(!earliestBooked)throw Error('No completed booking days found.');
  const presentMonday=monday(date);
  let latestCompleteWeek=shift(presentMonday,-7);
  const fullWeeks=new Set(all.filter(r=>r.bookedDay<date&&r.bookedWeek<presentMonday).map(r=>r.bookedWeek));
  while(latestCompleteWeek>earliestBooked&&!fullWeeks.has(latestCompleteWeek))latestCompleteWeek=shift(latestCompleteWeek,-7);
  // All available historical weeks, starting with the first *complete*
  // week covered by imported appointment reports. The forecast model already
  // uses all history; the homepage chart must use that same full window.
  const firstCoveredMonday=monday(firstAppointment);
  const historyStart=firstCoveredMonday===firstAppointment
   ?firstCoveredMonday:shift(firstCoveredMonday,7);
  if(historyStart>latestCompleteWeek)throw Error('No complete appointment weeks available.');
  const historyWeeks=Math.round((isoDay(latestCompleteWeek)-isoDay(historyStart))/604800000)+1;
  const holidayWeeks=new Set(),holidayDates=new Set();
  const urgentForecast=window.getHomeUrgentForecast?.({allRows:true});
  const lastForecastWeek=shift(presentMonday,4*7);
  for(let year=Number(historyStart.slice(0,4));year<=Number(shift(lastForecastWeek,6).slice(0,4));year++){
   for(const holiday of englandWalesBankHolidays(year)){holidayWeeks.add(monday(holiday));holidayDates.add(holiday);}
  }
  const adjustCount=createListSizeAdjuster(true);
  const weekDates=Array.from({length:historyWeeks},(_,i)=>shift(historyStart,i*7));
  const slots=all.filter(allowed);
  const groupNames={acute:[],routine:[]};
  for(const name of groupUrgencyNames.filter(isDashboardToggleOption)){
   const care=appointmentCare(name);
   if(care)groupNames[care].push(name);
  }
  const metrics={},series=[];
  for(const care of ['acute','routine']){
   const acute=care==='acute';
   const selected=acute?new Set(urgentForecast?.groups):null;
   const weekCounts=new Map(),adjustedCounts=new Map();
   for(const row of slots){
    if(careFor(row.slot)!==care||!row.bookedDay||row.bookedDay>=date)continue;
    if(acute&&(!selected.has(capacityUrgencyCategory(row.slot))||!locumMatches(row,'dailyForecastPage')))continue;
    const mondayKey=row.bookedWeek||monday(row.bookedDay);
    const count=weight(row);
    addCount(weekCounts,mondayKey,count);
    if(mondayKey>=historyStart&&mondayKey<=latestCompleteWeek&&!holidayWeeks.has(mondayKey)){
     if(!acute||(mondayKey>=urgentForecast.firstHistoryDate&&[1,2,3,4,5].includes(isoDay(row.bookedDay).getUTCDay()))){
      const adjusted=acute?urgentForecast.adjust(row.bookedDay,count):adjustCount(row.bookedDay,count);
      addCount(adjustedCounts,mondayKey,adjusted);
     }
    }
   }
   const adjustedHistory=weekDates.map(week=>adjustedCounts.get(week)??null);
   const history=GPCorrectness.smoothDemandSeries(weekDates.map((date,i)=>({date,count:adjustedHistory[i]})),{level:1})
    .map((point,i)=>adjustedHistory[i]===null?null:point.smoothed);
   // End the historical line at the observed value, without smoothing the fan anchor.
   const lastObserved=adjustedHistory.findLastIndex(Number.isFinite);
   if(lastObserved>=0)history[lastObserved]=adjustedHistory[lastObserved];
   let projection,peakForecast=[],forecastIssue='';
   if(acute){
    peakForecast=urgentForecast?.rows||[];
    const forecastByWeek=new Map(peakForecast.map(row=>[row.weekStart,row]));
    if(urgentForecast)forecastByWeek.set(urgentForecast.current.weekStart,urgentForecast.current);
    projection=Array.from({length:5},(_,i)=>{
     const weekStart=shift(presentMonday,i*7);
     return {...forecastByWeek.get(weekStart),weekStart};
    });
   }else{
    const completedWeeks=GPCorrectness.routineCompleteWeeks(weekDates,adjustedCounts,coverage,holidayWeeks);
    const predictor=GPCorrectness.routineRecentForecast(completedWeeks,presentMonday);
    if(!predictor)forecastIssue='Recent complete seven-day history unavailable';
    projection=Array.from({length:5},(_,i)=>{
     const weekStart=shift(presentMonday,i*7);
     const range=GPCorrectness.routineForecastForOpenWeekdays(predictor?.range?.(Math.max(1,i)),weekStart,holidayDates);
     return {...range,weekStart};
    });
   }
   const current=currentCareWeek(care,date,slots,acute?(urgentForecast?.adjust||adjustCount):adjustCount,holidayWeeks,holidayDates,coverage,firstAppointment,urgentForecast);
   if(current){
    projection[0].bookingsSoFar=current;
    if(!acute&&!current.error){
     const bounds=GPCorrectness.currentWeekForecastBounds(current,projection[0]);
     Object.assign(projection[0],{estimate:current.estimate,...bounds,nowcast:current});
    }
   }
   series.push({care,history,adjustedHistory,forecast:projection,forecastIssue,peakForecast,groups:groupNames[care],bookingMap:weekCounts});
  }
  const datedCoverage=coverage.filter(range=>GPCorrectness.validDate(range.asOf));
  const coveredCapacityWeeks=new Set(GPCorrectness.completeWeeks(datedCoverage,shift(latestCompleteWeek,7),56)
   .filter(week=>coverage.every(range=>
    range.end<week||range.start>shift(week,6)||range.asOf>(range.end<shift(week,6)?range.end:shift(week,6)))));
  const view=homeHistoryView(historyStart,presentMonday,series,homeHistoryMode());
  const axis=sharedAxis(view.series);
  series.forEach((item,i)=>renderCare(item.care,{...item,axis,historyStart,latestCompleteWeek,today:date,holidayWeeks,coveredCapacityWeeks,viewHistory:view.series[i].history,viewAdjustedHistory:view.series[i].adjustedHistory,viewStart:view.start},metrics));
  showAiInsights(home,date,metrics);
 }catch(error){
  showAiInsights(home,'',{});
  console.error('Home overview calculations could not be completed',error);
  for(const care of ['acute','routine']){setOutlook(care,'—','Unavailable');renderChart(care,[],[],care==='acute'?'#f03265':'#0b9c7f');}
 }finally{rendering=false}
}
window.updateHomeOverview=update;
})();
