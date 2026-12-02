const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
require('../sandbox/flexi-simulation.js');require('../sandbox/slot-release-priorities.js');
const S=global.FlexiSimulation,P=global.SlotReleasePriorities,opts={today:'2026-12-07',sameShortfall:0,weeklyShortfall:0,routineWait:5};
test('the Flexi bank is conserved and fills urgent targets as each week approaches',()=>{
 const weeks=S.generate(opts.today);assert.equal(weeks.length,8);const a=weeks.map((w,i)=>S.allocate(w,i,P.forWeek(P.copy(),i),opts));
 for(const [i,x] of a.entries()){
  assert.equal(x.unallocated+x.dailyTotal+x.weeklyTotal+x.routineConverted+x.plannedTotal,x.bankInitial);
  assert.ok(x.unallocated>=0);assert.equal(x.days.reduce((n,d)=>n+d.counts.booked+d.counts.embargoed,0),x.dailyTotal);
  assert.ok(x.days.every(d=>d.date===opts.today||d.counts.booked===0));
  assert.equal(x.planned.need,null);assert.equal(x.planned.counts.open,0);assert.equal(x.planned.counts.booked,x.plannedTotal);
  assert.equal(x.routine.counts.booked+x.routine.counts.open,x.routineTotal);assert.ok(x.routine.counts.booked>0);assert.ok(x.routine.counts.open>0);
 }
 assert.ok(a[7].unallocated>a[0].unallocated);
 assert.ok(a[0].days.every(d=>d.counts.booked+d.counts.embargoed===d.need));
 assert.equal(a[0].weeklyTotal,weeks[0].weeklyNeed);
 assert.equal(a[0].routineTotal,weeks[0].routineNeed);
 assert.ok(a[1].routineTotal>a[3].routineTotal);
});
test('routine opening respects priority, scope and the wait window',()=>{
 const week=S.generate(opts.today)[0],zero={dailyUrgent:50,weeklyUrgent:30,routine:0,planned:20},high={dailyUrgent:0,weeklyUrgent:0,routine:100,planned:0};
 const base=S.allocate(week,0,zero,opts);assert.equal(base.routineConverted,0);assert.equal(base.routine.counts.booked,week.routineExisting.booked);assert.equal(base.routine.counts.open,week.routineExisting.open);assert.ok(S.allocate(week,0,high,opts).routineTotal>0);assert.equal(S.allocate(week,0,high,{...opts,routineFraction:0}).routineConverted,0);assert.equal(S.allocate(week,5,high,opts).routineConverted,0);
 assert.ok(S.allocate(week,2,high,opts).routineTotal>S.allocate(week,2,{...high,routine:10},opts).routineTotal);
});
test('conversions never exceed a small Flexi bank',()=>{
 const week={...S.generate(opts.today)[0],bank:12},x=S.allocate(week,0,P.forWeek(P.copy(),0),opts);
 assert.equal(x.unallocated+x.dailyTotal+x.weeklyTotal+x.routineConverted+x.plannedTotal,12);
 assert.ok(x.unallocated>=0);
});
test('beta is practice administrator gated and uses synthetic data only',()=>{
 const app=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('dashboard.html','utf8'),beta=fs.readFileSync('sandbox/slot-release-beta.js','utf8');
 assert.match(html,/id="navSlotReleaseBeta" hidden/);assert.match(app,/\['sessionBuilder','slotRelease','slotReleaseBeta'\]\.includes\(which\)&&!canEditSessionBuilder\(\)/);assert.match(app,/navSlotReleaseBeta[^\n]*hidden=!canEditSessionBuilder/);assert.match(beta,/isSlotReleaseSandboxAuthorised/);assert.doesNotMatch(beta,/getSlotReleaseSandboxData|getSlotReleaseSandboxFilterOptions/);
});
