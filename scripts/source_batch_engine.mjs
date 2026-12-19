// Source-grounded signal rules, evaluated through the existing Replay fills.
import fs from 'node:fs';
import {prepareBacktest} from '../frontend/src/signalBacktest.js';
import {signalsFor} from '../frontend/src/tradingRules.js';
import {fundingWithPrices} from '../frontend/src/researchDiagnostics.js';
const DAY=86400000;
const marker=(b,dir)=>({time:b.time/1000,position:dir>0?'belowBar':'aboveBar'});
function ema(xs,n){
  const out=Array(xs.length).fill(null);if(xs.length<n)return out;
  let prev=xs.slice(0,n).reduce((s,x)=>s+x,0)/n;out[n-1]=prev;
  for(let i=n;i<xs.length;i++){prev+=(xs[i]-prev)*2/(n+1);out[i]=prev}
  return out;
}
function histogram(bars){
  const x=bars.map(b=>b.close),a=ema(x,12),b=ema(x,26);
  const line=x.map((_,i)=>a[i]===null||b[i]===null?null:a[i]-b[i]);
  const offset=line.findIndex(x=>x!==null);if(offset<0)return line;
  const sig=ema(line.slice(offset),9);
  return line.map((v,i)=>i<offset||sig[i-offset]===null?null:v-sig[i-offset]);
}
function dailyState(daily,hourly,values){
 let i=-1;
 return hourly.map(b=>{const end=b.time+3600000;while(i+1<daily.length&&daily[i+1].time+DAY<=end)i++;return i<0?null:values[i]});
}
export function sourceSignals(c,bars,daily){
 const p=c.params,events=[],emit=(i,d)=>events.push(marker(bars[i],d));
 if(c.kind==='existing')return signalsFor(p.rule,bars,{period:p.period},c.tf*60000);
 if(c.kind==='donchian'){
  const state=p.periods.map(n=>({n,on:false,stop:0}));let old=false;
  for(let i=0;i<bars.length;i++){
   for(const s of state){
    if(i<s.n-1)continue;
    const xs=bars.slice(i-s.n+1,i+1).map(b=>b.close),hi=Math.max(...xs),lo=Math.min(...xs),mid=(hi+lo)/2,x=bars[i].close;
    if(s.on){if(x<=s.stop)s.on=false;else s.stop=Math.max(s.stop,mid)}
    else if(x===hi&&hi>lo){s.on=true;s.stop=mid}
   }
   const on=i>=Math.max(...p.periods)-1&&state.filter(s=>s.on).length>=Math.ceil(state.length/2);
   // Emit a long state on every confirmed bar while active, so a warmup position
   // can establish the first executable entry after the selected date.
   if(on)emit(i,1);else if(old)emit(i,-1);old=on;
  }
 }else if(c.kind==='macd'){
  const h=histogram(bars),d=dailyState(daily,bars,histogram(daily));
  for(let i=1;i<bars.length;i++){
   if(h[i]===null||h[i-1]===null)continue;
   if(h[i]>0&&h[i-1]<=0&&(!p.gate||(d[i]!==null&&d[i]>0)))emit(i,1);
   if(h[i]<0&&h[i-1]>=0)emit(i,-1);
  }
 }else if(c.kind==='season'){
  const s=daily.map((b,i)=>p.sma&&i+1>=p.sma? b.close>daily.slice(i-p.sma+1,i+1).reduce((a,x)=>a+x.close,0)/p.sma:null);
  const trend=dailyState(daily,bars,s);
  for(let i=0;i<bars.length;i++)if(new Date(bars[i].time).getUTCHours()===20&&(!p.sma||trend[i]===true))emit(i,1);
 }else if(c.kind==='reversal'){
  for(let i=0;i<bars.length;i++){
   const ret=(bars[i].close/bars[i].open-1)*100;
   if(Math.abs(ret)>p.thresholdPct)emit(i,ret>0?-1:1);
  }
 }else if(c.kind==='session'){
  for(let i=23;i<bars.length;i++){
   // Signal at close immediately preceding session; prior same-session
   // return uses the interval starting 24h earlier and ending 12h earlier.
   if(new Date(bars[i].time+3600000).getUTCHours()!==p.hour)continue;
   const prior=bars[i-23],last=bars[i-12];
   if(!prior||!last||last.time-prior.time!==11*3600000)continue;
   const dir=Math.sign(last.close-prior.open)*(p.direction==='momentum'?1:-1);
   if(dir)emit(i,dir);
  }
 }else throw Error('Unknown source signal '+c.kind);
 return events;
}
export function evaluate(req){
 const {frames,configs,start,end,funding,fee,slip}=req;
 const hourly=frames[60],priced=fundingWithPrices(funding,hourly,3600000);
 const out=[];
 for(const c of configs){
  const b=frames[c.tf],span=c.tf*60000;
  try{
   if(!b||b.length<2)throw Error('Insufficient bars');
   const first=b.findIndex(x=>x.time>=start);if(first<1)throw Error('No warm-up bar');
   const active=b.slice(first-1).filter(x=>x.time<end);
   const signals=sourceSignals(c,b,frames[1440]);
   const sim=prepareBacktest(active,signals);
   const scenarios={S0:{feePct:fee,slippagePct:slip},S1:{feePct:fee*2,slippagePct:slip*2}};
   if(c.tf<=30)scenarios.S2={feePct:fee*2,slippagePct:slip*3};
   const result={id:c.id,signal_count:signals.filter(s=>s.time*1000>=start-span).length,scenarios:{}};
   for(const [name,cost] of Object.entries(scenarios)){
    const r=sim({...c.execution,...cost,span,funding:priced,strictGaps:true,metricsOnly:true,trackDaily:true});
    const trades=r.trades;const net=trades.map(t=>t.netPct);
    const wins=net.filter(v=>v>0),loss=-net.filter(v=>v<0).reduce((a,v)=>a+v,0);
    result.scenarios[name]={trades:trades.length,net_pct:r.equityReturnPct,marked_pp:r.totalMarkedPct,
     gross_after_slip_pp:trades.reduce((a,t)=>a+t.grossPct,0),fees_pp:trades.reduce((a,t)=>a+t.costPct,0),
     funding_pp:r.fundingPct,dd_pct:r.equityDDPct,adverse_dd_pct:r.adverseDDPct,
     avg_net_trade_pct:net.length?net.reduce((a,v)=>a+v,0)/net.length:null,
     pf:loss?wins.reduce((a,v)=>a+v,0)/loss:null,win_rate_pct:net.length?100*wins.length/net.length:null,
     avg_hold_bars:trades.length?trades.reduce((a,t)=>a+t.bars,0)/trades.length:null,open:!!r.open,daily:r.daily};
    if(name==='S0')result.executions=trades.map(t=>({entryTime:t.entryTime,exitTime:t.exitTime,direction:t.direction,entry:t.entry,exit:t.exit,netPct:t.netPct,bars:t.bars,reason:t.reason}));
   }
   out.push(result);
  }catch(e){out.push({id:c.id,error:String(e.message||e)})}
 }
 return out;
}
if(process.argv[1]&&process.argv[1].endsWith('source_batch_engine.mjs'))console.log(JSON.stringify(evaluate(JSON.parse(fs.readFileSync(0,'utf8')))));
