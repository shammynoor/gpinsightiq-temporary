(function(root){
'use strict';
const keys=['dailyUrgent','weeklyUrgent','routine','planned'],periods=['short','medium','long'];
const defaults={short:{dailyUrgent:37,weeklyUrgent:37,routine:8,planned:18},medium:{dailyUrgent:21,weeklyUrgent:20,routine:11,planned:48},long:{dailyUrgent:10,weeklyUrgent:9,routine:63,planned:18}};
const intPct=value=>Number.isInteger(value)&&value>=0&&value<=100;
function valid(value){return !!value&&periods.every(period=>value[period]&&keys.every(key=>intPct(value[period][key]))&&keys.reduce((sum,key)=>sum+value[period][key],0)===100)}
function migrate(value){const oldKeys=['urgent','routine','planned'];if(!value||!periods.every(p=>value[p]&&oldKeys.every(k=>intPct(value[p][k]))&&oldKeys.reduce((n,k)=>n+value[p][k],0)===100))return null;return Object.fromEntries(periods.map(p=>{const old=value[p],dailyUrgent=Math.ceil(old.urgent/2);return [p,{dailyUrgent,weeklyUrgent:old.urgent-dailyUrgent,routine:old.routine,planned:old.planned}]}));}
function copy(value){return JSON.parse(JSON.stringify(valid(value)?value:migrate(value)||defaults))}
function blend(a,b){return Object.fromEntries(keys.map(key=>[key,(a[key]+b[key])/2]))}
function forWeek(value,index){const weights=copy(value);if(index===0)return {...weights.short};if(index===1)return blend(weights.short,weights.medium);if(index===2)return {...weights.medium};if(index===3)return blend(weights.medium,weights.long);return {...weights.long};}
function adjust(value,period,key,newValue){const result=copy(value);if(!periods.includes(period)||!keys.includes(key)||!intPct(newValue))return result;const others=keys.filter(k=>k!==key),remaining=100-newValue,total=others.reduce((n,k)=>n+result[period][k],0),shares=others.map((k,i)=>({key:k,index:i,exact:total?remaining*result[period][k]/total:remaining/others.length}));let assigned=0;for(const item of shares){item.count=Math.floor(item.exact);assigned+=item.count;}shares.sort((a,b)=>(b.exact-b.count)-(a.exact-a.count)||a.index-b.index);for(let i=0;i<remaining-assigned;i++)shares[i].count++;result[period][key]=newValue;for(const item of shares)result[period][item.key]=item.count;return result;}
root.SlotReleasePriorities={valid,migrate,copy,forWeek,adjust};
})(typeof window==='undefined'?globalThis:window);
