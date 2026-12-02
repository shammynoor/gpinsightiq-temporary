(function(){
'use strict';
const q=id=>document.getElementById(id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const host=()=>{try{return window.parent!==window?window.parent:null}catch(_){return null}},authorised=()=>{try{return !!host()?.isSlotReleaseSandboxAuthorised?.()}catch(_){return false}};
const preferences=()=>host()?.gpChartPreferences?.read?.()||{},save=(key,value)=>host()?.gpChartPreferences?.write?.('slotReleaseBeta:'+key,value);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const displayDate=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const names=['Monday','Tuesday','Wednesday','Thursday','Friday'];
let weights=SlotReleasePriorities.copy(preferences()['slotReleaseBeta:priorityWeights']||preferences()['slotRelease:priorityWeights']);
const selections={groups:new Set(['GP','Nurse']),locum:new Set(['Regular','Locum']),modes:new Set(['Face to face','Telephone'])};
function scale(){return (selections.groups.size/2)*(selections.locum.size/2)*(selections.modes.size/2)}
function buildFilters(){
 const root=q('releaseFilters');root.replaceChildren();
 for(const [key,label] of [['groups','Clinician Groups'],['locum','Locum'],['modes','Consult mode']]){
  const section=el('section',undefined,'card'),details=el('details'),summary=el('summary',label),selected=el('p',undefined,'release-filter-summary'),stack=el('div',undefined,'release-filter-stack');
  const refresh=()=>selected.textContent=[...selections[key]].join(', ')||'None selected';
  for(const value of (key==='groups'?['GP','Nurse']:key==='locum'?['Regular','Locum']:['Face to face','Telephone'])){
   const row=el('label',undefined,'release-filter-row'),input=el('input'),caption=el('span',value);input.type='checkbox';input.checked=true;input.addEventListener('change',()=>{input.checked?selections[key].add(value):selections[key].delete(value);refresh();render()});row.append(input,caption);stack.append(row);
  }
  refresh();details.append(summary,selected,stack);section.append(details);root.append(section);
 }
 for(const [id,items] of [['routineClinician',[['group:GP','GP'],['group:Nurse','Nurse']]],['routineMode',[['Face to face','Face to face'],['Telephone','Telephone']]]]){const select=q(id);for(const [value,label] of items){const option=el('option',label);option.value=value;select.append(option)}select.addEventListener('change',render)}
}
function buildWeights(){
 const root=q('releasePriorityWeights');root.replaceChildren();const inputs=[];
 const periods=[['short','Short-term priority','This week and next week'],['medium','Medium-term priority','Weeks 2–4'],['long','Long-term priority','Weeks 4–8']],types=[['dailyUrgent','Daily urgent','#b85d72','#f9eaf0'],['weeklyUrgent','Weekly urgent','#b88a25','#f8f2e1'],['routine','Routine','#458e6b','#e7f4ec'],['planned','Planned care','#6389b4','#eaf1f9']];
 const refresh=()=>inputs.forEach(({period,key,input,out})=>{input.value=weights[period][key];out.textContent=input.value+'%';input.setAttribute('aria-valuetext',out.textContent)});
 for(const [period,title,dates] of periods){const card=el('section',undefined,'card'),details=el('details'),summary=el('summary'),label=el('span',title),small=el('small',dates),fields=el('div',undefined,'priority-weight-fields');label.append(small);summary.append(label);
  for(const [key,name,colour,bg] of types){const band=el('div',undefined,'priority-band'),caption=el('label'),text=el('span',name),out=el('output'),input=el('input');band.style.setProperty('--priority-colour',colour);band.style.setProperty('--priority-bg',bg);input.type='range';input.min=0;input.max=100;input.id='beta-'+period+'-'+key;input.setAttribute('aria-label',title+', '+name);caption.htmlFor=input.id;caption.append(text,out);band.append(caption,input);fields.append(band);inputs.push({period,key,input,out});input.addEventListener('input',()=>{weights=SlotReleasePriorities.adjust(weights,period,key,Number(input.value));refresh();scheduleRender()});input.addEventListener('change',()=>save('priorityWeights',weights));}
  details.append(summary,fields);card.append(details);root.append(card);
 }refresh();
}
let timer;function scheduleRender(){clearTimeout(timer);timer=setTimeout(render,500)}
function metric(name,entry,scale,kind){
 const cell=el('section',undefined,kind?'practice-weekly '+kind:'practice-day'),header=el('div',undefined,kind?'practice-weekly-head':'practice-day-head'),h=el('h4',name),c=entry.counts,total=c.booked+c.open+c.embargoed,diff=total-entry.need,label=el('p',diff<0?'Shortfall '+(-diff):'Excess '+diff,'practice-need-label');header.append(h,label);cell.append(header);
 const button=el('button',undefined,'practice-bar-button'),stack=el('span',undefined,'practice-bar-stack');button.type='button';stack.style.width=(100*total/scale)+'%';for(const [className,value] of [['booked',c.booked],['available',c.open],['embargoed',c.embargoed]]){const segment=el('span',undefined,'practice-bar-segment '+className);segment.style.width=(total?100*value/total:0)+'%';stack.append(segment)}const target=el('span',undefined,'practice-bar-target');target.style.left=(100*entry.need/scale)+'%';button.append(stack,target);button.title=name+': need '+entry.need+', booked '+c.booked+', open '+c.open+', embargoed '+c.embargoed;button.setAttribute('aria-label',button.title);cell.append(button);return cell;
}
function render(){
 if(!authorised())return;
 const root=q('practiceRows');root.replaceChildren();const day=today(),weeks=FlexiSimulation.generate(day,scale()),dayScale=Math.max(1,...weeks.flatMap(w=>w.days.map(d=>Math.max(d.need,d.counts.booked+d.counts.open+d.counts.embargoed))))*1.1,weekScale=Math.max(1,...weeks.flatMap(w=>[w.weekly,w.routine,w.planned].map(e=>Math.max(e.need,e.counts.booked+e.counts.open+e.counts.embargoed))))*1.1;
 q('releaseFilterNote').hidden=scale()===1;q('releaseFilterNote').textContent='The demonstration scales all example counts and needs to the selected synthetic filters.';
 for(const [i,w] of weeks.entries()){
  const card=el('section',undefined,'practice-week');card.append(el('h3','Week of '+displayDate(w.weekStart),'practice-week-title'));const dayStrip=el('div',undefined,'practice-day-strip');w.days.forEach((entry,j)=>{if(entry.date<day){const cell=el('section',undefined,'practice-day');cell.append(el('h4',names[j]),el('p','Day passed','practice-day-passed'));dayStrip.append(cell)}else dayStrip.append(metric(names[j],entry,dayScale))});card.append(dayStrip);
  const row=el('div',undefined,'practice-weekly-strip');row.append(metric('Weekly urgent',w.weekly,weekScale,'urgent'),metric('Routine',w.routine,weekScale,'routine'),metric('Planned care',w.planned,weekScale,'planned'));
  const selectedGroup=q('routineClinician').value.replace(/^group:/,''),selectedMode=q('routineMode').value;const groupFraction=selectedGroup?(selections.groups.has(selectedGroup)?1/Math.max(1,selections.groups.size):0):1,modeFraction=selectedMode?(selections.modes.has(selectedMode)?1/Math.max(1,selections.modes.size):0):1;
  const allocation=FlexiSimulation.allocate(w,i,SlotReleasePriorities.forWeek(weights,i),{routineFraction:groupFraction*modeFraction,today:day,sameShortfall:Number(q('urgentShortfall').value),weeklyShortfall:Number(q('weeklyUrgentShortfall').value),routineWait:Number(q('routineWait').value),routineScope:q('routineClinician').value,routineMode:q('routineMode').value});
  const flex=el('section',undefined,'practice-weekly flexi'),header=el('div',undefined,'practice-weekly-head');header.append(el('h4','Flexi slots'),el('p',allocation.total+' slots','practice-need-label'));const button=el('button',undefined,'flex-button'),bar=el('span',undefined,'flex-bar');button.type='button';const parts=[['flex-urgent',allocation.urgent],['flex-planned',allocation.planned],['flex-routine',allocation.routine],['flex-hold',allocation.unallocated]];for(const [cls,n]of parts){const piece=el('span',undefined,cls);piece.style.width=(allocation.total?100*n/allocation.total:0)+'%';bar.append(piece)}button.title='Flexi slots: '+allocation.urgent+' reserved for urgent; '+allocation.planned+' reserved for planned care; '+allocation.routine+' available to convert to routine; '+allocation.unallocated+' held flexible.';button.setAttribute('aria-label',button.title);button.append(bar);flex.append(header,button);row.append(flex);card.append(row,q('practiceLegendTemplate').content.cloneNode(true));const key=el('div',undefined,'flex-key');for(const [cls,label] of [['flex-urgent','Flexi: urgent reserve'],['flex-planned','planned reserve'],['flex-routine','routine release'],['flex-hold','still flexible']]){const s=el('span'),swatch=el('i',undefined,cls);s.append(swatch,document.createTextNode(label));key.append(s)}card.append(key);root.append(card);
  const panel=el('section',undefined,'practice-optimizer');panel.append(el('h4','Illustrative Flexi allocation'));for(const text of ['Hold '+allocation.urgent+' for urgent care and '+allocation.planned+' for planned care.',allocation.routine?'Release '+allocation.routine+' to routine for booking.':allocation.routineEligible?'No Flexi slots suggested for routine release.':'Routine release is outside the selected wait window.',allocation.unallocated+' remain flexible.'])panel.append(el('p',text));root.append(panel);
 }
}
function access(){const allowed=authorised();document.querySelector('main.shell').hidden=!allowed;q('sandboxLocked').hidden=allowed;if(!allowed)q('practiceRows').replaceChildren();return allowed}
for(const [id,key,def,percent] of [['urgentShortfall','sameDayShortfall',0,true],['weeklyUrgentShortfall','weeklyUrgentShortfall',0,true],['routineWait','routineWait',4,false]]){const input=q(id),saved=preferences()['slotReleaseBeta:'+key];if(Number.isInteger(saved)&&saved>=Number(input.min)&&saved<=Number(input.max))input.value=saved;else input.value=def;const update=()=>{q(id+'Value').textContent=percent?(input.value==='0'?'0%':'−'+input.value+'%'):input.value+(input.value==='1'?' week':' weeks');input.setAttribute('aria-valuetext',q(id+'Value').textContent)};update();input.addEventListener('input',()=>{update();scheduleRender()});input.addEventListener('change',()=>save(key,Number(input.value)))}
q('practiceDataSource').textContent='Synthetic demonstration data · not connected to practice reports.';q('optimisationStatus').textContent='Reserves are illustrative and recalculate when the settings change.';
if(access()){buildFilters();buildWeights();render()}setInterval(access,15000);
if(window.frameElement&&typeof ResizeObserver==='function'){const resize=()=>{try{window.frameElement.style.height=Math.ceil(document.documentElement.scrollHeight)+'px'}catch(_){}};new ResizeObserver(resize).observe(document.body);window.addEventListener('load',resize)}
})();
