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
  stopPct=0,targetPct=0,side='both',split=.7,exitMode,span,metricsOnly=false}={}){
  const fee=Number(feePct)/100,slip=Number(slippagePct)/100;
  const amount=Math.max(1,Math.floor(Number(holding)||1));
  const exitModel=exitMode||(stopPct>0&&targetPct>0?'tp-sl':'time');
  const brackets=exitModel==='tp-sl'||exitModel==='bracket';
  const timed=exitModel==='time'||exitModel==='tp-sl';
  const trades=[];
  let position=null,pending=0,skipped=0,gaps=0;
  const qualifies=d=>d&&(side==='both'||side===(d>0?'long':'short'));
  const width=span||closedCandles[1]?.time-closedCandles[0]?.time;
  function settle(i,raw,reason,atOpen=false,ambiguous=false){
    const {dir,entry,entryIndex}=position;
    const exit=raw*(1-dir*slip),grossPct=100*dir*(exit/entry-1);
    const costPct=100*fee*(1+exit/entry);
    const exitTime=closedCandles[i].time+(atOpen?0:width);
    trades.push({signalIndex:entryIndex-1,signalTime:closedCandles[entryIndex-1].time/1000,
      entryIndex,entryTime:closedCandles[entryIndex].time,exitTime,exitIndex:i,
      bars:i-entryIndex+Number(!atOpen),direction:dir===1?'long':'short',
      entry,exit,grossPct,costPct,netPct:grossPct-costPct,reason,ambiguous});
    position=null;
  }
  // At most one open position. A decision at close can only fill on the next open.
  for(let i=1;i<closedCandles.length;i++){
    const bar=closedCandles[i],previous=closedCandles[i-1];
    const dir=events.get(previous.time/1000);
    if(bar.time-previous.time!==width){
      if(position||qualifies(dir))gaps++;
      position=null;continue;
    }
    if(position&&exitModel==='opposite'&&dir===-position.dir)settle(i,bar.open,'opposite',true);
    if(qualifies(dir)){
      if(position)skipped++;
      else if(bar.open>0){
        const entry=bar.open*(1+dir*slip);
        position={dir,entry,entryIndex:i,stop:entry*(1-dir*stopPct/100),target:entry*(1+dir*targetPct/100)};
      }
    }
    if(!position)continue;
    const p=position;
    if(brackets){
      const long=p.dir>0;
      if(long?bar.open<=p.stop:bar.open>=p.stop){settle(i,bar.open,'gap-stop',true);continue}
      if(long?bar.open>=p.target:bar.open<=p.target){settle(i,bar.open,'gap-target',true);continue}
      const stop=long?bar.low<=p.stop:bar.high>=p.stop;
      const target=long?bar.high>=p.target:bar.low<=p.target;
      if(stop||target){
        settle(i,stop?p.stop:p.target,stop&&target?'ambiguous-stop-first':stop?'stop':'target',false,stop&&target);
        continue;
      }
    }
    if(timed&&i-p.entryIndex+1>=amount)settle(i,bar.close,'holding');
  }
  const last=events.get(closedCandles.at(-1)?.time/1000);
  pending=Number(!!position||!!qualifies(last));
  // The offline runner derives its daily statistics directly from the same fills.
  if(metricsOnly)return {trades,open:position,gaps};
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
      avgBars:mean(list.map(t=>t.bars)),
      ambiguities:list.filter(t=>t.ambiguous).length};
  };
  // Split at the selected fraction of completed candles; trades crossing boundary are excluded.
  const splitIndex=Math.floor(closedCandles.length*split);
  const insample=trades.filter(t=>t.exitIndex<splitIndex);
  const oos=trades.filter(t=>t.entryIndex>=splitIndex);
  return {trades,pending,skipped,gaps,open:position,summary:summarize(trades),
    long:summarize(trades.filter(t=>t.direction==='long')),short:summarize(trades.filter(t=>t.direction==='short')),
    insample:summarize(insample),oos:summarize(oos),holding:amount,
    usedBars:closedCandles.length,exitModel,
    note:'One position at a time. Gross/net % ignore funding and liquidation.'};
}

export function backtestIndicator(candles,id,settings={},options={}){
  return backtestSignal(candles,signalsFor(id,candles,settings,options?.span),options);
}
export function compareHoldingPeriods(candles,id,settings={},opts={},periods=HOLDING_PERIODS){
  // Same signal set for all holding horizons; no cherry-picking from the best.
  const markerEvents=signalsFor(id,candles,settings,opts?.span);
  return periods.map(holding=>backtestSignal(candles,markerEvents,{...opts,holding}));
}
