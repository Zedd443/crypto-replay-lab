import {INDICATORS,INDICATOR_SETTINGS} from './indicators.js';
import {TF_MILLISECONDS} from './ghostScenario.js';
const names=new Map(INDICATORS.map(([id,name])=>[id,name]));
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export function parsePresets(raw){
  const data=JSON.parse(raw);
  if(data?.version!==1||!Array.isArray(data.candidates)||data.candidates.length>50000)
    throw Error('Choose research_presets.json from the optimizer.');
  if(!data.candidates.length)throw Error('No candidates in this run. Check status.csv and your coverage.');
  return data.candidates.map((p,i)=>{
    const invalid=()=>{throw Error('Invalid preset at row '+(i+1))};
    if(!p||!names.has(p.indicator)||typeof p.pair!=='string'||!/^[A-Z0-9]+USDT$/.test(p.pair)||
       !['Benchmark','Audit','Optimizer'].includes(p.kind)||typeof p.passed!=='boolean'||
       !day(p.start)||!day(p.through)||p.start>p.through||
       !Number.isInteger(p.minutes)||!['long','short','both'].includes(p.side)||
       !['opposite','time','tp-sl'].includes(p.exitMode)||!Number.isInteger(p.holding)||p.holding<1||p.holding>200||
       !Number.isInteger(p.n)||p.n<0||![p.net_pp,p.stress_pp,p.feePct,p.slippagePct].every(Number.isFinite)||
       [p.feePct,p.slippagePct].some(x=>x<0||x>=2.5)||!p.parameters||typeof p.parameters!=='object'||Array.isArray(p.parameters))invalid();
    if(p.warmup!==undefined&&(!Number.isInteger(p.warmup)||p.warmup<0||p.warmup>2000)||p.funding!==undefined&&typeof p.funding!=='boolean')invalid();
    if(p.exitMode==='tp-sl'&&![p.stopPct,p.targetPct].every(x=>Number.isFinite(x)&&x>=.001&&x<=99))invalid();
    const tf=Object.keys(TF_MILLISECONDS).find(k=>TF_MILLISECONDS[k]===p.minutes*60000);
    const fields=INDICATOR_SETTINGS[p.indicator]||[];
    if(!tf||Object.keys(p.parameters).some(k=>!fields.some(f=>f[0]===k)))invalid();
    for(const [k,,base,lo,hi] of fields){
      const x=p.parameters[k]??base;
      if(!Number.isFinite(x)||x<lo||x>hi||(!['deviation','ratio','threshold','minGap'].includes(k)&&!Number.isInteger(x)))invalid();
    }
    if(p.indicator==='macd'&&(p.parameters.fast??12)>=(p.parameters.slow??26))invalid();
    return {...p,tf,index:i,label:[p.kind,p.pair,names.get(p.indicator),tf,p.side,p.exitMode==='tp-sl'?'TP/SL · '+p.holding+' bars':p.exitMode==='time'?p.holding+' bars':'opposite',
      p.passed?'passed':'diagnostic',p.stress_pp.toFixed(2)+' pp (2×)'].join(' · ')};
  });
}
