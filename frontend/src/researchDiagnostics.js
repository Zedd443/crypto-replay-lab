// Deterministic, descriptive diagnostics. Randomization stays within UTC
// calendar months, and preserves the number of decisions and their sides.
import {prepareBacktest} from './signalBacktest.js';
const random=seed=>()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296};
export function blockInterval(values, repetitions=399,seed=8341){
 const x=values.filter(Number.isFinite),n=x.length;if(n<12)return null;
 const rng=random(seed),k=Math.max(2,Math.ceil(Math.sqrt(n))),means=[];
 for(let r=0;r<repetitions;r++){
   let sum=0,count=0;
   while(count<n){const i=Math.floor(rng()*n);for(let j=0;j<k&&count<n;j++,count++)sum+=x[(i+j)%n]}
   means.push(sum/n);
 }
 means.sort((a,b)=>a-b);return [means[Math.floor(.025*repetitions)],means[Math.floor(.975*repetitions)]];
}
export function matchedNull(bars,events,options,trials=39){
 if(bars.length<30||!events.length)return null;
 const groups=new Map(),indexes=new Map();
 for(let i=0;i<bars.length-1;i++){
   if(bars[i+1].time-bars[i].time!==(options.span||bars[1].time-bars[0].time))continue;
   const month=new Date(bars[i].time).toISOString().slice(0,7);
   if(!groups.has(month))groups.set(month,[]);
   groups.get(month).push(i);indexes.set(bars[i].time/1000,month);
 }
 const byMonth=new Map();
 for(const e of events){
   const month=indexes.get(e.time);if(!month)continue;
   if(!byMonth.has(month))byMonth.set(month,[]);
   byMonth.get(month).push(e);
 }
 if(!byMonth.size)return null;
 const rng=random(64397),runs=[];
 for(let r=0;r<trials;r++){
   const marks=[];
   for(const [month,es] of byMonth){
     const positions=groups.get(month).slice();
     for(let i=0;i<es.length&&i<positions.length;i++){
       const j=i+Math.floor(rng()*(positions.length-i));
       [positions[i],positions[j]]=[positions[j],positions[i]];
       marks.push({...es[i],time:bars[positions[i]].time/1000});
     }
   }
   const result=prepareBacktest(bars,marks)({...options,metricsOnly:true});
   runs.push(result.totalMarkedPct);
 }
 runs.sort((a,b)=>a-b);
 return {trials,median:runs[Math.floor(trials/2)],low:runs[Math.floor(.05*trials)],high:runs[Math.floor(.95*trials)]};
}
export function fundingWithPrices(events,bars,span){
 let i=0;
 return (events||[]).flatMap(f=>{
   while(i+1<bars.length&&bars[i+1].time+span<=f.time)i++;
   const b=bars[i];
   return b&&b.time+span<=f.time?[{time:f.time,rate:f.rate,price:b.close}]:[];
 });
}
