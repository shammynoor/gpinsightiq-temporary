const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Rolling=require('../rolling-slot-snapshots.js'),dates=require('../data-correctness.js');
const src=fs.readFileSync('app.js','utf8'),code=src.slice(src.indexOf('async function replaceExistingCSV(file){',src.indexOf('let iqSources=')));
const contribution=rows=>{const maps=Array.from({length:8},()=>new Map());for(const [date,status,count] of rows)maps[1].set(JSON.stringify([date,'GP',status,'Doctor','',600,'slot']),count);return {kind:'slot',maps,valid:0,skipped:0,dna:null,sessionCategories:[]}};
async function upload({duplicate=false,allow=true}={}){
 const current=new Date(Date.now()-60000),today=dates.londonDate(current),d=n=>dates.shift(today,n);
 const original=contribution([[d(-30),'Booked',1],[d(-10),'Available',2],[d(-4),'Available',3],[d(16),'Available',5]]);
 const incoming=duplicate?original:contribution([[d(-10),'Available',2],[d(-4),'Booked',3],[d(2),'Available',4]]);
 const source={kind:'slot',source_name:'original.csv',source_key:'old',clinical_at:new Date(current.getTime()-86400000).toISOString(),revision:1},saved=[],messages=[],confirmations=[];
 const c={iqUploading:false,csvDropBusy:false,isOwner:true,canUploadPracticeReports:()=>true,iqUploadStatus:{textContent:''},iqSources:[],iqContributions:new Map([['old',{revision:1,value:original}]]),iqBridge:{practice:{id:'practice',name:'Practice'},ensure:async()=>{},list:async()=>[source],save:async x=>saved.push(x)},Papa:{parse:()=>({meta:{fields:[]}})},detectAnalyticsReportKind:()=> 'slot',parseSlotReportCSV:()=>({columns:[],rows:[]}),parseCSVContribution:()=>incoming,GPSessionsHistory:{holderTokens:async()=>new Map()},GPRollingSlots:Rolling,GPCorrectness:dates,confirm:message=>{confirmations.push(message);return allow},loadFolder:async()=>true,csvDropStatus:message=>messages.push(message),window:{},Date,Number,Map,JSON,Error};vm.createContext(c);vm.runInContext(code,c);await c.replaceExistingCSV({name:'renamed.csv',size:1,lastModified:current.getTime(),text:async()=>''});return {saved,messages,confirmations,source,original,d};
}
test('renamed weekly snapshot reconciles overlap and keeps earlier history',async()=>{
 const r=await upload();assert.equal(r.saved.length,1,r.messages.join(' '));const saved=r.saved[0];assert.equal(saved.contribution.snapshotType,'rolling-complete');assert.equal(saved.contribution.snapshotFrom,r.d(-10));assert.match(r.confirmations[0],/replace overlapping older report data/);
 const effective=Rolling.reconcile([{key:'old',clinicalAt:r.source.clinical_at,contribution:r.original},{key:'new',clinicalAt:saved.clinical_at,contribution:saved.contribution}]);
 const counts=new Map();for(const e of effective)for(const [key,n] of e.contribution.maps[1]){const [day,,status]=JSON.parse(key);counts.set(day+' '+status,(counts.get(day+' '+status)||0)+n)}
 assert.equal(counts.get(r.d(-30)+' Booked'),1);assert.equal(counts.get(r.d(-10)+' Available'),2);assert.equal(counts.get(r.d(-4)+' Booked'),3);assert.equal(counts.has(r.d(-4)+' Available'),false);assert.equal(counts.get(r.d(2)+' Available'),4);assert.equal(counts.get(r.d(16)+' Available'),5);
});
test('identical renamed report is ignored without saving',async()=>{const r=await upload({duplicate:true});assert.equal(r.saved.length,0);assert.match(r.messages.at(-1),/already saved.*Duplicate data was ignored/i)});
test('declining replacement leaves existing reports untouched',async()=>{const r=await upload({allow:false});assert.equal(r.saved.length,0)});
