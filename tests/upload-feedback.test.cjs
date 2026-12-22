const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8');
const status=source.slice(source.indexOf('function csvDropStatus('),source.indexOf('function csvDropOverlay('));
const start=source.indexOf('async function replaceExistingCSV(file){',source.indexOf('let iqSources='));
const upload=source.slice(start);
async function run(refreshOK,{isOwner=true,updateReports=false,name="report.csv"}={}){
 const statusEl={textContent:'',classList:{toggle(){}}},events=[],saved=[],names=[];
 const maps=Array.from({length:8},()=>new Map());maps[1].set('test',2);
 const context={iqUploading:false,csvDropBusy:false,isOwner,iqUploadStatus:{textContent:''},iqSources:[],iqContributions:new Map(),
  iqBridge:{ensure:async()=>{},list:async()=>[],save:async entry=>saved.push(entry),updateReports,practice:{name:'Test'},importNamedClinicians:async entries=>names.push(...entries)},
  Papa:{parse:()=>({meta:{fields:[]},data:[]})},detectAnalyticsReportKind:()=>'slot',parseCSVContribution:()=>({kind:'slot',maps}),
  GPSessionsHistory:{holderTokens:async()=>new Map()},parseSlotReportCSV:()=>({columns:[],rows:[]}),
  confirm:()=>true,loadFolder:async()=>refreshOK,showRefreshFeedback:(message,loading)=>events.push({message,loading}),
  $:()=>statusEl,Date,Number,Map,JSON,Error,window:{collectNamedClinicians:()=>[{name:"Test Clinician",user_type:"GP"}]}};
 const access=source.slice(source.indexOf('function canUploadPracticeReports('),source.indexOf('function applyAccessMode('));
 vm.createContext(context);vm.runInContext(access+status+'\n'+upload,context);
 await context.replaceExistingCSV({name,size:10,lastModified:Date.now()-60000,text:async()=>''});
 return {events,saved,names,status:context.iqUploadStatus.textContent};
}
(async()=>{let ok=await run(true);assert.equal(ok.saved.length,1);assert.equal(ok.names.length,1);assert.doesNotMatch(JSON.stringify(ok.saved),/Test Clinician/);assert.equal(ok.events.at(-1).loading,false);assert.match(ok.status,/^Saved/);let fail=await run(false);assert.equal(fail.saved.length,1);assert.equal(fail.events.at(-1).loading,false);assert.match(fail.status,/Report saved.*do not upload/i);const updater=await run(true,{isOwner:false,updateReports:true});
 assert.equal(updater.saved.length,1);assert.equal(updater.names.length,1);
 const blocked=await run(true,{isOwner:false,updateReports:true,name:'settings.json'});
 assert.equal(blocked.saved.length,0);assert.match(blocked.status,/require a practice administrator/);
 const viewer=await run(true,{isOwner:false});
 assert.equal(viewer.saved.length,0);assert.match(viewer.events.at(-1).message,/upload access is required/);
 console.log('Upload feedback checks passed: successful and failed refresh stop the spinner and preserve saved status.');})().catch(e=>{console.error(e);process.exit(1)});
