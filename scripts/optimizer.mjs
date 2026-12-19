import fs from 'node:fs';
import readline from 'node:readline';
import {SIGNALS,signalsFor,ruleFor} from './tradingRules.js';
import {prepareBacktest} from './signalBacktest.js';
import {fundingWithPrices} from './researchDiagnostics.js';
import {DEFAULT_INDICATOR_OPTIONS as defaults,INDICATOR_SETTINGS as fields} from './indicators.js';
console.log(JSON.stringify(SIGNALS.map(r=>({...r,defaults:defaults[r.id]||{},fields:fields[r.id]||[]}))));
let key,bars,history,lastSignature,simulate,priced,ratePrefix;
function fundingBefore(time,inclusive=false){let lo=0,hi=priced.length;while(lo<hi){let m=(lo+hi)>>1;if(priced[m].time<time||(inclusive&&priced[m].time===time))lo=m+1;else hi=m}return ratePrefix[lo]}
function metrics(a,bars,o){
 const tr=a.trades, dayms=86400000,start=bars[0].time,end=bars.at(-1).time+(bars[1].time-start),days=Math.ceil((end-start)/dayms),daily=new Float64Array(days),win=new Float64Array(6);
 let n=tr.length,net=0,peak=0,dd=0,gain=0,loss=0,nt=0,holds=0;
 for(const t of tr){
  net+=t.netPct;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);
  if(t.netPct>0){gain+=t.netPct;nt++}else loss-=t.netPct;holds+=t.bars;

 }
 // Daily fixed-notional marked P&L increments (includes ongoing positions).
 // A close at midnight belongs to the previous day; a next-open fill belongs to the new day.
 let j=0,realized=0,prior=0,bi=0;
 const span=bars[1].time-start;
 for(let day=0;day<days;day++){
   const deadline=Math.min(end,start+(day+1)*dayms);
   while(j<tr.length&&(tr[j].exitTime<deadline||tr[j].exitTime===deadline&&!['opposite','gap-stop','gap-target'].includes(tr[j].reason)))realized+=tr[j++].netPct;
   let lo=bi,hi=bars.length;while(lo+1<hi){let mid=(lo+hi)>>1;if(bars[mid].time+span<=deadline)lo=mid;else hi=mid}bi=lo;
   const active=tr[j]||a.open;
   let mark=realized;
   if(active){
     const entryTime=active.entryTime??bars[active.entryIndex].time;
     if(entryTime<deadline){
       const dir=active.dir??(active.direction==='long'?1:-1),ratio=bars[bi].close*(1-dir*o.slippagePct/100)/active.entry;
       const amount=100*dir*(fundingBefore(deadline)-fundingBefore(entryTime,true))/active.entry;
       mark+=100*dir*(ratio-1)-o.feePct*(1+ratio)-amount;
     }
   }
   if(day===days-1)mark=a.totalMarkedPct;
   daily[day]=mark-prior;prior=mark;
 }
 for(let i=0;i<days;i++)win[Math.min(5,Math.floor(i*6/days))]+=daily[i];
 let mean=a.totalMarkedPct/days,sd=Math.sqrt(daily.reduce((a,x)=>a+(x-mean)**2,0)/Math.max(1,days-1));
 return {days,n,net_pp:net,marked_pp:a.totalMarkedPct,open_pp:a.endNetPct,dd_pp:dd,equity_return_pct:a.equityReturnPct,equity_dd_pct:a.equityDDPct,adverse_dd_pct:a.adverseDDPct,mae_pct:a.worstMAEPct,funding_pp:a.fundingPct,pf:loss?gain/loss:gain?1e9:0,sharpe:sd?mean/sd*Math.sqrt(365):0,win_pct:n?100*nt/n:0,avg_pct:n?net/n:0,avg_bars:n?holds/n:0,positive:[...win].filter(x=>x>0).length,blocks:[...win],daily:[...daily]};
}
for await(const line of readline.createInterface({input:process.stdin})){
 try{
 const {file,id,p,opts,details,start,funding=[]}=JSON.parse(line);
 if(file!==key){history=JSON.parse(fs.readFileSync(file));bars=start==null?history:history.filter(b=>b.time>=start);priced=fundingWithPrices(funding,history,bars[1].time-bars[0].time);ratePrefix=[0];for(const f of priced)ratePrefix.push(ratePrefix.at(-1)+f.rate*f.price);key=file;lastSignature=null}
 const signature=JSON.stringify([id,p]);
 if(signature!==lastSignature){simulate=prepareBacktest(bars,signalsFor(id,history,p,bars[1].time-bars[0].time).filter(m=>m.time*1000>=bars[0].time));lastSignature=signature}
 const r=ruleFor(id,p);
 console.log(JSON.stringify(opts.map(o=>{
 const a=simulate({...o,funding:priced,metricsOnly:true});
 const b=simulate({...o,funding:priced,feePct:o.feePct*2,slippagePct:o.slippagePct*2,metricsOnly:true});
 const {daily,blocks,...m}=metrics(a,bars,o),stress=metrics(b,bars,{...o,feePct:o.feePct*2,slippagePct:o.slippagePct*2});
 return {...m,stress_pp:stress.net_pp,stress_marked_pp:stress.marked_pp,stress_dd_pp:stress.dd_pp,stress_equity_dd_pct:stress.equity_dd_pct,stress_adverse_dd_pct:stress.adverse_dd_pct,stress_equity_return_pct:stress.equity_return_pct,stress_positive:stress.positive,stress_blocks:JSON.stringify(stress.blocks),open_end:!!a.open,gaps:a.gaps,dropped:a.droppedPositions,source:r.mode,rule:r.description,reference:r.url,...(details?{trades:a.trades,daily_stress:stress.daily}: {})};
 })));
 }catch(e){console.log(JSON.stringify({error:String(e.stack||e)}))}
}
