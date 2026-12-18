import {evaluateTrades} from './research.js';
import {calculateIndicator} from './indicators.js';
export const horizons=[1,3,5,10,20,50];
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
export function ranks(a){
 const sorted=[...a].sort((x,y)=>x-y),map=new Map();
 for(let i=0;i<a.length;){
   let j=i+1;while(j<a.length&&sorted[j]===sorted[i])j++;
   map.set(sorted[i],(i+j-1)/2);i=j;
 }
 return a.map(z=>map.get(z));
}
export function correlation(x,y){
 const a=avg(x),b=avg(y);
 let xx=0,yy=0,xy=0;
 for(let i=0;i<x.length;i++){
   xx+=(x[i]-a)**2;yy+=(y[i]-b)**2;xy+=(x[i]-a)*(y[i]-b);
 }
 return xx&&yy?xy/Math.sqrt(xx*yy):null;
}
export function values(id,bars,length){
 const points=calculateIndicator(id,bars,{length}).series[0].points;
 const map=new Map(points.map(p=>[p.time*1000,p.value]));
 return bars.map(b=>map.get(b.time));
}
// Labels exist only in this historical evaluation module. Use a fixed
// non-overlapping grid, next-open entry and rolling past-only cutoffs.
export function evaluate(rows,id,other,length,feePct,span){
 const bars=rows.filter(b=>b.complete),signal=values(id,bars,length),peer=other?values(other,bars,length):[];
 const start=Math.floor(bars.length*.6);
 const pairs=signal.flatMap((a,i)=>Number.isFinite(a)&&Number.isFinite(peer[i])?[[a,peer[i]]]:[]).slice(-120);
 const x=pairs.map(p=>p[0]),y=pairs.map(p=>p[1]);
 const rx=ranks(x),ry=ranks(y);
 const top=rx.map(z=>z>=.8*x.length),right=ry.map(z=>z>=.8*x.length);
 const union=top.filter((v,i)=>v||right[i]).length;
 const results=horizons.map(h=>{
   const scores=[],returns=[],upper=[],lower=[],bull=[],bear=[];
   for(let i=start;i+h<bars.length;i+=h){
     if(bars[i+h].time-bars[i].time!==span*h||!Number.isFinite(signal[i]))continue;
     const training=signal.slice(Math.max(0,i-250),i).filter(Number.isFinite).sort((a,b)=>a-b);
     if(training.length<30)continue;
     const ret=100*(bars[i+h].close/bars[i+1].open-1)-2*feePct;
     scores.push(signal[i]);returns.push(ret);
     if(signal[i]>training[Math.floor(training.length*.8)])upper.push(ret);
     if(signal[i]<training[Math.floor(training.length*.2)])lower.push(ret);
     (bars[i].close>=bars[i-20].close?bull:bear).push(ret);
   }
   const groups={all:returns,upper,lower,bull,bear};
   const stats=Object.fromEntries(Object.entries(groups).map(([key,items])=>{
     const result=evaluateTrades(items.map((pnl,exit_ms)=>({status:'closed',pnl,exit_ms})));
     return [key,{count:result.count,average:result.expectancy,winRate:result.winRate,
       profitFactor:result.profitFactor,total:items.length?result.grossPnl:null,dd:items.length?result.maxDrawdown:null}];
   }));
   return {h,stats,n:scores.length,ic:correlation(ranks(scores),ranks(returns)),base:avg(returns),
     upper:avg(upper),u:upper.length,lower:avg(lower),l:lower.length,bull:avg(bull),bear:avg(bear)};
 });
 return {results,n:x.length,pearson:correlation(x,y),spearman:correlation(rx,ry),overlap:union?top.filter((v,i)=>v&&right[i]).length/union:null};
}
