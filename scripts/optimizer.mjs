import fs from 'node:fs';
import readline from 'node:readline';
import {SIGNALS,signalsFor,ruleFor} from './tradingRules.js';
import {prepareBacktest} from './signalBacktest.js';
import {DEFAULT_INDICATOR_OPTIONS as defaults,INDICATOR_SETTINGS as fields} from './indicators.js';
console.log(JSON.stringify(SIGNALS.map(r=>({...r,defaults:defaults[r.id]||{},fields:fields[r.id]||[]}))));
// Cache one file and one signal stream per worker, bounded even on long runs.
let key,bars,lastSignature,simulate;
function metrics(tr,bars,o){
 const dayms=86400000,start=bars[0].time,end=bars.at(-1).time+(bars[1].time-start),days=Math.ceil((end-start)/dayms),daily=new Float64Array(days),win=new Float64Array(6);
 let n=tr.length,net=0,peak=0,dd=0,gain=0,loss=0,nt=0,holds=0,stress=0,stressPeak=0,stressDD=0;const stressWins=new Float64Array(6);
 for(const t of tr){
  net+=t.netPct;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);
  if(t.netPct>0){gain+=t.netPct;nt++}else loss-=t.netPct;
  holds+=t.bars;
  const day=Math.max(0,Math.min(days-1,Math.floor((t.exitTime-start)/dayms)));
  daily[day]+=t.netPct;win[Math.min(5,Math.floor(day*6/days))]+=t.netPct;
  const sign=t.direction==='long'?1:-1,s=o.slippagePct/100,f=o.feePct/100;
  const ratio=t.exit/t.entry*(1-2*sign*s)/(1-sign*s)*(1+sign*s)/(1+2*sign*s);
  const stressed=100*(sign*(ratio-1)-2*f*(1+ratio));stress+=stressed;stressPeak=Math.max(stressPeak,stress);stressDD=Math.max(stressDD,stressPeak-stress);stressWins[Math.min(5,Math.floor(day*6/days))]+=stressed;
 }
 let mean=net/days,sd=Math.sqrt(daily.reduce((a,x)=>a+(x-mean)**2,0)/Math.max(1,days-1));
 return {days,n,net_pp:net,dd_pp:dd,pf:loss?gain/loss:gain?1e9:0,sharpe:sd?mean/sd*Math.sqrt(365):0,win_pct:n?100*nt/n:0,avg_pct:n?net/n:0,avg_bars:n?holds/n:0,positive:[...win].filter(x=>x>0).length,stress_pp:stress,stress_dd_pp:stressDD,stress_positive:[...stressWins].filter(v=>v>0).length};
}
for await(const line of readline.createInterface({input:process.stdin})){
 try{
 const {file,id,p,opts,details}=JSON.parse(line);
 if(file!==key){bars=JSON.parse(fs.readFileSync(file));key=file;lastSignature=null}
 const signature=JSON.stringify([id,p]);
 if(signature!==lastSignature){
   simulate=prepareBacktest(bars,signalsFor(id,bars,p,bars[1].time-bars[0].time));
   lastSignature=signature;
 }
 const r=ruleFor(id,p);
 console.log(JSON.stringify(opts.map(o=>{
 const a=simulate({...o,metricsOnly:true});
 const m=metrics(a.trades,bars,o);
 if(o.exitMode==='tp-sl'||o.exitMode==='bracket'){
   const stressed=simulate({...o,feePct:o.feePct*2,slippagePct:o.slippagePct*2,metricsOnly:true});
   const other=metrics(stressed.trades,bars,o);
   m.stress_pp=other.net_pp;m.stress_dd_pp=other.dd_pp;m.stress_positive=other.positive;
 }
 return {...m,open_end:!!a.open,gaps:a.gaps,source:r.mode,rule:r.description,reference:r.url,...(details?{trades:a.trades}:{})};
 })));
 }catch(e){console.log(JSON.stringify({error:String(e.stack||e)}))}
}
