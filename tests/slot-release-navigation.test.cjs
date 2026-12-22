const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('dashboard.html','utf8'),forecast=fs.readFileSync('forecast.js','utf8');
function setup(allowed,updateReports=false){
 const els=new Map(),el=id=>{if(!els.has(id)){const classes=new Set(['hidden']);els.set(id,{id,hidden:false,attrs:{},setAttribute(name,value){this.attrs[name]=value;},classList:{add(...a){a.forEach(x=>classes.add(x))},remove(...a){a.forEach(x=>classes.delete(x))},toggle(n,v){if(v===undefined)v=!classes.has(n);v?classes.add(n):classes.delete(n)},contains(n){return classes.has(n)}},removeAttribute(name){delete this[name]}})}return els.get(id)};
 const recorded=[],window={updateHomeOverview(){},renderUrgentPlanningCalendar(){}};const c={window,document:{getElementById:el,body:{classList:el('body').classList}},$:el,canEditSessionBuilder:()=>allowed,isOwner:allowed,iqBridge:{platformAdmin:false,updateReports,recordWorkspacePage:(p)=>recorded.push(p)},writeChartPreference(){},readChartPreferences:()=>({}),renderPracticeUsers(){},renderPracticeSettings(){},updateDashboardDateContext(){},refreshPrimaryApptTypeBoxes(){},closeDayView2Calendar(){},closeDashboardMenus(){},hideDayView2Tooltip(){},updateHomePracticeName(){},setTimeout(){}};
 vm.createContext(c);const pages=app.slice(app.indexOf('const workspacePages='),app.indexOf("$('historicBreakdown').addEventListener"));vm.runInContext(pages+'\nthis.navigate=showPage;',c);const access=app.slice(app.indexOf('function canUploadPracticeReports(){'),app.indexOf('async function identifyOwner()'));const reportTabs=app.slice(app.indexOf("let practiceSettingsTab='users'"),app.indexOf('function practicePermissionUsers('));vm.runInContext(access+reportTabs+'\nthis.apply=applyAccessMode;',c);return {c,el,recorded};
}
test('slot release menu is directly below urgent planning 2 and hidden by default, including its CSS',()=>{assert.match(html, /id="navUrgentPlanning2"[^>]*>Urgent Planning 2<\/button><button type="button" id="navSlotRelease" hidden>Slot Release<\/button>/);assert.match(html,/nav-availability-dropdown button\[hidden\]\{display:none!important\}/);assert.doesNotMatch(html,/sessionBuilderReleaseTab|sessionBuilderReleasePanel/);assert.match(forecast,/\['slotReleasePage','sessionBuilderPage'/)});
test('practice administrator can open Slot Release and return to another page',()=>{const h=setup(true);h.c.apply();assert.equal(h.el('navSlotRelease').hidden,false);h.c.navigate('slotRelease');assert.equal(h.el('slotReleasePage').classList.contains('hidden'),false);assert.match(h.el('slotReleaseFrame').src,/slot-release-preview\.html/);assert.equal(h.recorded.at(-1),'slotRelease');h.c.navigate('urgentPlanning2');assert.equal(h.el('slotReleasePage').classList.contains('hidden'),true)});
test('practice viewer cannot open Slot Release, including on saved history restore',()=>{const h=setup(false);h.c.apply();assert.equal(h.el('navSlotRelease').hidden,true);h.c.navigate('slotRelease');assert.equal(h.el('slotReleaseFrame').src,undefined);assert.equal(h.el('slotReleasePage').classList.contains('hidden'),true);assert.deepEqual(h.recorded,[]);h.c.navigate('slotRelease',{historyMode:'restore'});assert.equal(h.el('homePage').classList.contains('hidden'),false);assert.equal(h.el('slotReleaseFrame').src,undefined)});
test('losing administrator access hides the item and unloads Slot Release',()=>{const h=setup(false);h.el('slotReleaseFrame').src='private';h.el('slotReleasePage').classList.remove('hidden');h.c.apply();assert.equal(h.el('navSlotRelease').hidden,true);assert.equal(h.el('slotReleaseFrame').src,undefined);assert.equal(h.el('slotReleasePage').classList.contains('hidden'),true)});

test('Data Updater can open reports and retains the viewer restrictions',()=>{
 const h=setup(false,true);
 h.c.apply();
 assert.equal(h.el('navPracticeSettings').hidden,false);
 assert.equal(h.el('practiceTab-users').hidden,true);
 assert.equal(h.el('practiceTab-list').hidden,true);
 assert.equal(h.el('navSlotRelease').hidden,true);
 h.c.navigate('practiceSettings');
 assert.equal(h.el('practiceSettingsPage').classList.contains('hidden'),false);
 h.c.navigate('home');
 h.c.navigate('people');
 h.c.navigate('slotReleaseBeta');
 assert.equal(h.el('homePage').classList.contains('hidden'),false);
 assert.equal(h.el('peoplePage').classList.contains('hidden'),true);
 assert.equal(h.el('slotReleaseBetaFrame').src,undefined);
});
