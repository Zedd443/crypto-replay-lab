import {signalsFor} from './tradingRules.js';
export {SIGNALS} from './tradingRules.js';
export const HOLDING_PERIODS=[1,3,5,10,20,50];

const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
const wilson=(wins,n,z=1.96)=>{
  if(!n)return null;
  const p=wins/n,den=1+z*z/n;
  const middle=(p+z*z/(2*n))/den;
  const half=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/den;
  return [100*Math.max(0,middle-half),100*Math.min(1,middle+half)];
};
export function backtestSignal(candles,markerEvents,options){
  return prepareBacktest(candles,markerEvents)(options);
}
// Reuse the closed-bar snapshot and decision map across execution settings.
export function prepareBacktest(candles,markerEvents){
  const closedCandles=candles.filter(c=>c.complete);
  const events=new Map();
  for(const m of markerEvents){
    const dir=m.position==='belowBar'?1:m.position==='aboveBar'?-1:0;
    events.set(m.time,events.has(m.time)&&events.get(m.time)!==dir?0:dir);
  }
  return options=>simulate(closedCandles,events,options);
}
function simulate(closedCandles,events,{holding=5,feePct=.05,slippagePct=0,
  stopPct=0,targetPct=0,side='both',split=.7,exitMode,span,metricsOnly=false,funding=[],entryMask=null,eligibleDays=null,strictGaps=false,trackDaily=false}={}){
  const fee=Number(feePct)/100,slip=Number(slippagePct)/100;
  const amount=Math.max(1,Math.floor(Number(holding)||1));
  const exitModel=exitMode||(stopPct>0&&targetPct>0?'tp-sl':'time');
  const brackets=exitModel==='tp-sl'||exitModel==='bracket';
  const timed=exitModel==='time'||exitModel==='tp-sl';
  const trades=[];
  // Funding rates are decimal fractions with a contemporaneous mark/price proxy.
  const rates=funding.filter(f=>Number.isFinite(f.time)&&Number.isFinite(f.rate)&&Number.isFinite(f.price)&&f.price>0).sort((a,b)=>a.time-b.time);
  let fundingIndex=0, equity=1, equityPeak=1, equityDD=0, equityAdverseDD=0, worstMAE=0, dropped=0;
  const mark=(value,adverse=false)=>{
    if(!Number.isFinite(value))return;
    if(!adverse){equityPeak=Math.max(equityPeak,value);equityDD=Math.max(equityDD,equityPeak?(equityPeak-value)/equityPeak*100:0)}
    equityAdverseDD=Math.max(equityAdverseDD,equityPeak?(equityPeak-value)/equityPeak*100:0);
  };
  const netAt=(p,raw)=>{const ratio=raw*(1-p.dir*slip)/p.entry;return 100*p.dir*(ratio-1)-100*fee*(1+ratio)-p.fundingPct};
  const adverseAt=(p,raw)=>{
    const mae=Math.max(0,-100*p.dir*(raw/p.entry-1));
    p.maePct=Math.max(p.maePct,mae);worstMAE=Math.max(worstMAE,p.maePct);
    mark(equity*(1+netAt(p,raw)/100),true);
  };
  const accrue=(p,until,include=true)=>{
    while(fundingIndex<rates.length&&(rates[fundingIndex].time<until||include&&rates[fundingIndex].time===until)){
      const f=rates[fundingIndex++];
      if(p&&f.time>closedCandles[p.entryIndex].time)p.fundingPct+=100*p.dir*f.rate*f.price/p.entry;
    }
  };
  let position=null,pending=0,skipped=0,gaps=0;
  const daily={}, exposure={};
  const dayOf=t=>Math.floor(t/86400000)*86400000;
  const eligible=t=>eligibleDays===null||eligibleDays.has(dayOf(t));
  const mayEnter=t=>entryMask===null||entryMask.has(t/1000);
  const qualifies=d=>d&&(side==='both'||side===(d>0?'long':'short'));
  const width=span||closedCandles[1]?.time-closedCandles[0]?.time;
  function settle(i,raw,reason,atOpen=false,ambiguous=false){
    const {dir,entry,entryIndex}=position;
    const exit=raw*(1-dir*slip),grossPct=100*dir*(exit/entry-1);
    const costPct=100*fee*(1+exit/entry);
    const exitTime=closedCandles[i].time+(atOpen?0:width);
    const netPct=grossPct-costPct-position.fundingPct;
    adverseAt(position,raw);
    equity*=Math.max(0,1+netPct/100);
    mark(equity);
    trades.push({signalIndex:entryIndex-1,signalTime:closedCandles[entryIndex-1].time/1000,
      entryIndex,entryTime:closedCandles[entryIndex].time,exitTime,exitIndex:i,
      bars:i-entryIndex+Number(!atOpen),direction:dir===1?'long':'short',
      entry,exit,grossPct,costPct,fundingPct:position.fundingPct,netPct,maePct:position.maePct,netR:brackets&&stopPct>0?netPct/stopPct:null,reason,ambiguous});
    position=null;
  }
  // At most one open position. A decision at close can only fill on the next open.
  for(let i=1;i<closedCandles.length;i++){
    const bar=closedCandles[i],previous=closedCandles[i-1];
    const dir=events.get(previous.time/1000);
    try {
    if(bar.time-previous.time!==width){
      if(strictGaps&&position)throw Error('Missing price while holding: '+bar.time);
      if(position||qualifies(dir))gaps++;
      if(position){dropped++;mark(equity*(1+netAt(position,previous.close)/100))}
      position=null;accrue(null,bar.time);continue;
    }
    accrue(position,bar.time);
    if(position&&!eligible(bar.time))settle(i,bar.open,'universe-exit',true);
    if(position&&exitModel==='opposite'&&dir===-position.dir)settle(i,bar.open,'opposite',true);
    if(qualifies(dir)&&eligible(bar.time)&&mayEnter(previous.time)){
      if(position)skipped++;
      else if(bar.open>0){
        const entry=bar.open*(1+dir*slip);
        position={dir,entry,entryIndex:i,stop:entry*(1-dir*stopPct/100),target:entry*(1+dir*targetPct/100),fundingPct:0,maePct:0};
      }
    }
    if(!position)continue;
    const p=position;
    if(trackDaily){const day=dayOf(bar.time);const e=exposure[day]||[0,0];e[p.dir>0?0:1]++;exposure[day]=e}
    if(brackets){
      const long=p.dir>0;
      if(long?bar.open<=p.stop:bar.open>=p.stop){settle(i,bar.open,'gap-stop',true);continue}
      if(long?bar.open>=p.target:bar.open<=p.target){settle(i,bar.open,'gap-target',true);continue}
      const stop=long?bar.low<=p.stop:bar.high>=p.stop;
      const target=long?bar.high>=p.target:bar.low<=p.target;
      if(stop||target){
        // For a stop use the actual stop price; for a target the adverse
        // extreme of the exit bar is only a conservative bound.
        adverseAt(p,stop?p.stop:(long?bar.low:bar.high));
        accrue(p,bar.time+width,false);
        settle(i,stop?p.stop:p.target,stop&&target?'ambiguous-stop-first':stop?'stop':'target',false,stop&&target);
        continue;
      }
    }
    adverseAt(p,p.dir===1?bar.low:bar.high);
    accrue(p,bar.time+width,false);
    if(timed&&i-p.entryIndex+1>=amount)settle(i,bar.close,'holding');
    else mark(equity*(1+netAt(p,bar.close)/100));
    } finally {
      if(trackDaily)daily[dayOf(bar.time)]=equity*Math.max(0,1+(position?netAt(position,bar.close):0)/100);
    }
  }
  const last=events.get(closedCandles.at(-1)?.time/1000);
  pending=Number(!!position||!!qualifies(last));
  // The offline runner derives its daily statistics directly from the same fills.
  const endNetPct=position&&closedCandles.length?netAt(position,closedCandles.at(-1).close):0;
  const totalMarkedPct=trades.reduce((sum,t)=>sum+t.netPct,0)+endNetPct;
  const markedEquity=equity*Math.max(0,1+endNetPct/100);
  const equityMetrics={endNetPct,totalMarkedPct,equityReturnPct:100*(markedEquity-1),equityDDPct:equityDD,
    adverseDDPct:equityAdverseDD,worstMAEPct:worstMAE,droppedPositions:dropped,fundingPct:trades.reduce((a,t)=>a+t.fundingPct,0)+(position?.fundingPct||0)};
  if(metricsOnly)return {trades,open:position,gaps,...equityMetrics,...(trackDaily?{daily,exposure}: {})};
  const summarize=list=>{
    const wins=list.filter(t=>t.netPct>0),losses=list.filter(t=>t.netPct<0);
    const returns=list.map(t=>t.netPct),sum=returns.reduce((a,b)=>a+b,0);
    let cumulative=0,peak=0,maxDrawdown=0;
    for(const t of [...list].sort((a,b)=>a.exitIndex-b.exitIndex)){
      cumulative+=t.netPct;peak=Math.max(peak,cumulative);
      maxDrawdown=Math.max(maxDrawdown,peak-cumulative);
    }
    const grossWin=wins.reduce((a,b)=>a+b.netPct,0);
    const grossLoss=-losses.reduce((a,b)=>a+b.netPct,0);
    const average=mean(returns);
    const variance=returns.length>1?returns.reduce((v,r)=>v+(r-average)**2,0)/(returns.length-1):0;
    return {sharpe:variance>0?average/Math.sqrt(variance):null,count:list.length,wins:wins.length,losses:losses.length,
      winRate:list.length?100*wins.length/list.length:null,
      winRateCI:wilson(wins.length,list.length),expectancy:mean(returns),
      avgReturn:mean(returns),
      medianReturn:returns.length?[...returns].sort((a,b)=>a-b)[Math.floor(returns.length/2)]:null,
      profitFactor:grossLoss>0?grossWin/grossLoss:null,
      totalNetPct:sum,maxDrawdown,
      avgNetR:mean(list.filter(t=>t.netR!=null).map(t=>t.netR)),worstMAEPct:list.length?list.reduce((v,t)=>Math.max(v,t.maePct),0):null,
      avgBars:mean(list.map(t=>t.bars)),
      ambiguities:list.filter(t=>t.ambiguous).length};
  };
  // Split at the selected fraction of completed candles; trades crossing boundary are excluded.
  const splitIndex=Math.floor(closedCandles.length*split);
  const insample=trades.filter(t=>t.exitIndex<splitIndex);
  const oos=trades.filter(t=>t.entryIndex>=splitIndex);
  return {trades,pending,skipped,gaps,open:position,...equityMetrics,summary:summarize(trades),
    long:summarize(trades.filter(t=>t.direction==='long')),short:summarize(trades.filter(t=>t.direction==='short')),
    insample:summarize(insample),oos:summarize(oos),holding:amount,
    usedBars:closedCandles.length,exitModel,
    note:'One position at a time. Rate data, if supplied, use marked price proxy. Liquidation not modeled.'};
}

export function backtestIndicator(candles,id,settings={},options={}){
  return backtestSignal(candles,signalsFor(id,candles,settings,options?.span),options);
}
export function compareHoldingPeriods(candles,id,settings={},opts={},periods=HOLDING_PERIODS){
  // Same signal set for all holding horizons; no cherry-picking from the best.
  const markerEvents=signalsFor(id,candles,settings,opts?.span);
  return periods.map(holding=>backtestSignal(candles,markerEvents,{...opts,holding}));
}
