const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {shift,monday,validDate}=require('../data-correctness.js');
function rangeFor({covered=true}={}){
 const code=fs.readFileSync('forecast.js','utf8');
 const start=code.indexOf('  const residuals=[];'),end=code.indexOf('  const current=calculateWeekWithRange',start);
 assert.ok(start>=0&&end>start);
 const parts=new Map();
 for(let week='2026-08-03',i=0;week<'2026-11-30';week=shift(week,7),i++)for(let j=0;j<5;j++)parts.set(shift(week,j),new Map([['Urgent',20+(i%5)-2]]));
 const c={start:'2026-08-03',end:'2026-11-29',today:'2026-11-30',monday,shift,parts,groups:['Urgent'],holidayDates:new Set(),slotReportCoverage:covered?[{start:'2026-08-03',end:'2026-11-29',asOf:'2026-11-30'}]:[],GPCorrectness:{validDate},forecastAdjust:(_day,n)=>n,quantileNeeds:(values,p)=>{const sorted=[...values].sort((a,b)=>a-b),pos=(sorted.length-1)*p,lo=Math.floor(pos),hi=Math.ceil(pos);return sorted[lo]+(sorted[hi]-sorted[lo])*(pos-lo)},calculateWeek:weekStart=>({weekStart,estimate:100,days:Array.from({length:5},(_,i)=>({holiday:weekStart==='2026-12-21'&&i===4}))})};
 return vm.runInNewContext(code.slice(start,end)+'\ncalculateWeekWithRange;',c);
}
test('urgent weekly ranges use historical variation and narrow for fewer open days',()=>{
 const range=rangeFor(),normal=range('2026-12-14'),holiday=range('2026-12-21');
 assert.ok(normal.low<100&&normal.high>100);
 assert.ok(holiday.low>=normal.low&&holiday.high<=normal.high);
 assert.equal(holiday.estimate,100);
});
test('urgent ranges are unavailable without enough covered history',()=>{
 const result=rangeFor({covered:false})('2026-12-14');
 assert.equal(result.estimate,100);assert.equal(result.low,undefined);assert.equal(result.high,undefined);
});
test('home urgent projection retains the forecast limits',()=>{
 const src=fs.readFileSync('home-overview.js','utf8');
 assert.match(src,/\.\.\.forecastByWeek\.get\(weekStart\),weekStart/);
});
