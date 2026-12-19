// A shared strategy configuration: indicator settings remain separate.
export const DEFAULT_STRATEGY={side:'both',exitMode:'opposite',holding:5,feePct:.05,slippagePct:0,stopPct:1,targetPct:2,split:70,markerMode:'fills'};
export function strategyOptions(value={}){
  value=value||{};
  const d=DEFAULT_STRATEGY;
  const number=(k,lo,hi,integer=false)=>{
    const v=Number(value[k]);
    return value[k]!==''&&Number.isFinite(v)&&v>=lo&&v<=hi&&(!integer||Number.isInteger(v))?v:d[k];
  };
  return {
    side:['both','long','short'].includes(value.side)?value.side:d.side,
    exitMode:['opposite','time','bracket','tp-sl'].includes(value.exitMode)?value.exitMode:d.exitMode,
    holding:number('holding',1,200,true),feePct:number('feePct',0,5),slippagePct:number('slippagePct',0,5),
    stopPct:number('stopPct',.001,99),targetPct:number('targetPct',.001,99),split:number('split',1,99,true),
    markerMode:value.markerMode==='raw'?'raw':'fills'
  };
}
export function executionOptions(value,span){
  const s=strategyOptions(value);
  return {...s,span,split:s.split/100};
}
export function strategyMarkers(result,bars){
  const closed=bars.filter(c=>c.complete);
  const entry=(i,long)=>({time:closed[i].time/1000,position:long?'belowBar':'aboveBar',shape:long?'arrowUp':'arrowDown',
    color:long?'#18b998':'#e7657f',text:long?'LONG':'SHORT'});
  const markers=result.trades.flatMap(t=>{
    const long=t.direction==='long';
    return [entry(t.entryIndex,long),{time:closed[t.exitIndex].time/1000,position:long?'aboveBar':'belowBar',
      color:t.netPct>=0?'#45d5b1':'#ff647b',shape:'circle',text:'EXIT '+t.reason}];
  });
  if(result.open)markers.push(entry(result.open.entryIndex,result.open.dir>0));
  return markers.sort((a,b)=>a.time-b.time);
}
