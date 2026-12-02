const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
require('../sandbox/flexi-simulation.js');require('../sandbox/slot-release-priorities.js');
const S=global.FlexiSimulation,P=global.SlotReleasePriorities,opts={today:'2026-12-07',sameShortfall:0,weeklyShortfall:0,routineWait:5};
test('the example reserves from one finite pool and holds more flexible capacity in later weeks',()=>{
 const weeks=S.generate(opts.today);assert.equal(weeks.length,8);const allocations=weeks.map((w,i)=>S.allocate(w,i,P.forWeek(P.copy(),i),opts));
 for(const a of allocations){assert.equal(a.urgent+a.planned+a.routine+a.unallocated,a.total);assert.ok(Object.values(a).filter(Number.isFinite).every(n=>n>=0));}
 assert.ok(weeks[7].flex>weeks[0].flex);assert.ok(allocations[7].unallocated>allocations[0].unallocated);assert.ok(allocations[7].urgent<allocations[0].urgent);
});
test('routine release respects priority, scope and the wait window',()=>{
 const week=S.generate(opts.today)[0],zero={dailyUrgent:50,weeklyUrgent:30,routine:0,planned:20},high={dailyUrgent:0,weeklyUrgent:0,routine:100,planned:0};
 const roomy={...week,flex:300};assert.equal(S.allocate(roomy,0,zero,opts).routine,0);assert.ok(S.allocate(roomy,0,high,opts).routine>0);assert.equal(S.allocate(roomy,0,high,{...opts,routineFraction:0}).routine,0);assert.equal(S.allocate(roomy,5,high,opts).routine,0);
});
test('beta is practice administrator gated and uses synthetic data only',()=>{
 const app=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('dashboard.html','utf8'),beta=fs.readFileSync('sandbox/slot-release-beta.js','utf8');
 assert.match(html,/id="navSlotReleaseBeta" hidden/);assert.match(app,/\['sessionBuilder','slotRelease','slotReleaseBeta'\]\.includes\(which\)&&!canEditSessionBuilder\(\)/);assert.match(app,/navSlotReleaseBeta[^\n]*hidden=!canEditSessionBuilder/);assert.match(beta,/isSlotReleaseSandboxAuthorised/);assert.doesNotMatch(beta,/getSlotReleaseSandboxData|getSlotReleaseSandboxFilterOptions/);
});
