(function(root){
'use strict';
const keys=['urgent','routine','planned'],periods=['short','medium','long'];
const defaults={short:{urgent:74,routine:8,planned:18},medium:{urgent:41,routine:11,planned:48},long:{urgent:19,routine:63,planned:18}};
function valid(value){return !!value&&periods.every(period=>value[period]&&keys.every(key=>Number.isInteger(value[period][key])&&value[period][key]>=0&&value[period][key]<=100)&&keys.reduce((sum,key)=>sum+value[period][key],0)===100)}
function copy(value){return JSON.parse(JSON.stringify(valid(value)?value:defaults))}
function blend(a,b){return Object.fromEntries(keys.map(key=>[key,(a[key]+b[key])/2]))}
function forWeek(value,index){const weights=valid(value)?value:defaults;if(index===0)return {...weights.short};if(index===1)return blend(weights.short,weights.medium);if(index===2)return {...weights.medium};if(index===3)return blend(weights.medium,weights.long);return {...weights.long};}
function adjust(value,period,key,newValue){const result=copy(value);if(!periods.includes(period)||!keys.includes(key)||!Number.isInteger(newValue)||newValue<0||newValue>100)return result;const others=keys.filter(k=>k!==key),remaining=100-newValue,total=result[period][others[0]]+result[period][others[1]],first=total?Math.round(remaining*result[period][others[0]]/total):Math.round(remaining/2);result[period][key]=newValue;result[period][others[0]]=first;result[period][others[1]]=remaining-first;return result;}
root.SlotReleasePriorities={valid,copy,forWeek,adjust};
})(typeof window==='undefined'?globalThis:window);
