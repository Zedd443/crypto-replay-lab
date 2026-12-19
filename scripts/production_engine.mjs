// JSON stdin/stdout worker; uses the same closed-bar decisions and fills as Research.
import {readFileSync} from 'node:fs';
import {signalsFor} from '../frontend/src/tradingRules.js';
import {prepareBacktest} from '../frontend/src/signalBacktest.js';
import {fundingWithPrices} from '../frontend/src/researchDiagnostics.js';
const req=JSON.parse(readFileSync(0,'utf8'));
const {bars,config,scenarios,eligible,start,end,funding=[],draws=0,seed=8341}=req;
const span=config.tf*60000;
const decisions=c=>signalsFor(c.rule,bars,c.params,span);
const parent=decisions(config);
const first=bars.findIndex(b=>b.time>=start);
if(first<1)throw Error('Missing warm-up bar');
const active=bars.slice(first-1).filter(b=>b.time<end);
const eligibleDays=new Set(eligible);
const validTimes=new Set(active.slice(0,-1).filter((b,i)=>active[i+1].time-b.time===span && eligibleDays.has(Math.floor(active[i+1].time/86400000)*86400000)).map(b=>b.time/1000));
const events=parent.filter(e=>validTimes.has(e.time));
const priced=fundingWithPrices(funding,bars,span);
if(priced.length!==funding.length)throw Error('Funding price unavailable');
const run=prepareBacktest(active,parent);
const confirm=config.gate?new Map(decisions(config.gate).map(e=>[e.time,e.position])):null;
const mask=confirm?new Set(events.filter(e=>confirm.get(e.time)===e.position).map(e=>e.time)):null;
const opts={...config.execution,span,eligibleDays,strictGaps:true,metricsOnly:true,trackDaily:true,funding:priced};
const compact=a=>({daily:a.daily,exposure:a.exposure,trades:a.trades,open:!!a.open,gaps:a.gaps,adverseDDPct:a.adverseDDPct,equityReturnPct:a.equityReturnPct,fundingPct:a.fundingPct});
const results={};
for(const [name,cost] of Object.entries(scenarios))results[name]=compact(run({...opts,...cost,entryMask:mask}));
const nulls=[];
if(mask&&draws){
 // The regime is a causal 20-bar price change (no future regime labels).
 const regime=new Map(),groups=new Map();
 for(let i=20;i<bars.length;i++)regime.set(bars[i].time/1000,bars[i].close>=bars[i-20].close?'up':'down');
 for(const e of events){
   const k=[e.position,regime.get(e.time)||'warmup'].join(':');
   if(!groups.has(k))groups.set(k,[]);
   groups.get(k).push(e.time);
 }
 let state=seed>>>0;
 const rand=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
 const stress=scenarios.S2||scenarios.S1;
 for(let r=0;r<draws;r++){
   const selected=new Set();
   for(const group of groups.values()){
     const n=group.filter(t=>mask.has(t)).length,x=group.slice();
     for(let i=0;i<n;i++){const j=i+Math.floor(rand()*(x.length-i));[x[i],x[j]]=[x[j],x[i]];selected.add(x[i]);}
   }
   const a=run({...opts,...stress,entryMask:selected});
   nulls.push({daily:a.daily,exposure:a.exposure,open:!!a.open,adverseDDPct:a.adverseDDPct});
 }
}
console.log(JSON.stringify({results,nulls,decisions:events.length,accepted:mask?mask.size:events.length}));
