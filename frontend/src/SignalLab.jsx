import React,{useMemo,useState,useEffect} from 'react';
import MetricGuide from './MetricGuide.jsx';
import SignalPreview,{Curves} from './SignalPreview.jsx';
import Evaluation from './Evaluation.jsx';
import {matchedNull,blockInterval,fundingWithPrices} from './researchDiagnostics.js';
import {duration} from './holding.js';
import {TF_MILLISECONDS} from './ghostScenario.js';
import {HOLDING_PERIODS,prepareBacktest} from './signalBacktest.js';
import {kalmanModes,ruleFor,signalsFor,SIGNALS} from './tradingRules.js';
import {FIXED_RULES,INDICATORS,DEFAULT_INDICATOR_OPTIONS,INDICATOR_SETTINGS,calculateIndicator} from './indicators.js';
import {useSelection,selectRule} from './signalSelection.js';
import {strategyOptions} from './strategyOptions.js';

const fmt=(x,unit='')=>Number.isFinite(x)?x.toFixed(3)+unit:'—';
const pct=x=>fmt(x,'%');
const when=ms=>new Date(ms).toISOString().slice(0,16).replace('T',' ');
const names=Object.fromEntries(INDICATORS.map(([id,label])=>[id,label]));
const menu=['Adaptation','Experimental'].map(mode=><optgroup label={mode==='Adaptation'?'Published method adaptations':'Experimental combinations'} key={mode}>
  {SIGNALS.filter(s=>s.mode===mode).sort((a,b)=>a.label.localeCompare(b.label)).map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
</optgroup>);
function Summary({result}){
  return <div className="signal-table-wrap"><table className="signal-table" aria-label="Performance breakdown">
    <thead><tr>{['Sample','Closed','Win rate','Avg net','Sum (pp)','Profit factor','Max DD (pp)','Avg bars','Sharpe / trade'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{[['Selected',result.summary],['Long',result.long],['Short',result.short],['In sample',result.insample],['Out of sample',result.oos]].map(([label,s])=>
      <tr key={label}><td>{label}</td><td>{s.count}</td><td>{pct(s.winRate)}</td><td>{pct(s.expectancy)}</td>
       <td>{s.count?fmt(s.totalNetPct):'—'}</td><td>{fmt(s.profitFactor)}</td><td>{s.count?fmt(s.maxDrawdown):'—'}</td><td>{fmt(s.avgBars)}</td><td>{fmt(s.sharpe)}</td></tr>)}</tbody>
  </table></div>;
}
export default function SignalLab({candles,timeframe,isDemo,historySymbol,ready=true,preset,incomplete,warmup=[],fundingEvents=[],fundingStatus}){
  const active=useSelection();
  const initial=preset?{id:preset.indicator,parameters:preset.parameters,strategy:preset}:active;
  const [id,pick]=useState(initial?.id||'kalman');
  const [settings,edit]=useState(()=>({...DEFAULT_INDICATOR_OPTIONS,...(initial?{[initial.id]:{...DEFAULT_INDICATOR_OPTIONS[initial.id],...initial.parameters}}:{})}));
  const [exit,setExit]=useState(()=>strategyOptions(initial?.strategy).exitMode),[side,setSide]=useState(()=>strategyOptions(initial?.strategy).side);
  const [inputs,setInputs]=useState(()=>strategyOptions(initial?.strategy));
  const [raw,toggle]=useState(false),[nullOpen,setNullOpen]=useState(false);
  useEffect(()=>{
    if(active&&!preset){pick(active.id);edit(prev=>({...prev,[active.id]:{...DEFAULT_INDICATOR_OPTIONS[active.id],...active.parameters}}));const s=strategyOptions(active.strategy);setInputs(s);setExit(s.exitMode);setSide(s.side)}
  },[active,preset]);
  const span=TF_MILLISECONDS[timeframe],params=settings[id]||{};
  const rule=ruleFor(id,params);
  const fixed=FIXED_RULES.includes(id);
  const timed=exit==='time'||exit==='tp-sl',bracket=exit==='bracket'||exit==='tp-sl';
  const fields=[
    ...(timed?[['holding','Holding period',5,1,200]]:[]),
    ...(bracket?[['stopPct','Stop loss %',1,.001,99],['targetPct','Take profit %',2,.001,99]]:[]),
    ['feePct','Fee % per side',.05,0,5],['slippagePct','Slippage % per fill',0,0,5],['split','In sample %',70,1,99]
  ];
  const definitions=INDICATOR_SETTINGS[id]||[];
  const integer=k=>!['ratio','deviation','threshold','minGap','stopPct','targetPct','feePct','slippagePct'].includes(k);
  const allowed=(source,[key,,base,min,max])=>{
    const v=source[key]??base;
    return v!==''&&+v>=min&&+v<=max&&(!integer(key)||Number.isInteger(+v));
  };
  const valid=fields.every(f=>allowed(inputs,f))&&definitions.every(f=>allowed(params,f))&&
    (id!=='macd'||+params.fast<+params.slow);
  const input=(source,change)=>([key,label,base,min,max])=><label key={key}>{label}
    <input type="number" aria-label={label} min={min} max={max} step={integer(key)?1:'any'}
      value={source[key]??base} aria-invalid={!allowed(source,[key,label,base,min,max])}
      onChange={e=>change({...source,[key]:e.target.value})}/>
  </label>;
  const bars=useMemo(()=>candles.filter(c=>c.complete),[candles]);
  const history=useMemo(()=>[...warmup.filter(c=>c.complete&&c.time<(bars[0]?.time??Infinity)),...bars],[warmup,bars]);
  const {events,overlay}=useMemo(()=>{
    if(!valid||!ready)return {events:[]};
    const output=calculateIndicator(id,history,params);
    return {events:signalsFor(id,history,params,span,output).filter(e=>e.time*1000>=bars[0]?.time),
      overlay:INDICATORS.find(row=>row[0]===id)[2]==='overlay'?output.series[0].points.filter(p=>p.time*1000>=bars[0]?.time):undefined};
  },[id,bars,history,params,span,valid,ready]);
  const funding=useMemo(()=>fundingWithPrices(fundingEvents,history,span),[fundingEvents,history,span]);
  const options={...inputs,exitMode:exit,side,span,split:inputs.split/100,funding};
  const splitIndex=Math.floor(bars.length*options.split);
  const invalidFields=[...fields.filter(f=>!allowed(inputs,f)),...definitions.filter(f=>!allowed(params,f))];
  const simulate=useMemo(()=>prepareBacktest(bars,events),[bars,events]);
  const result=simulate(options);
  const s=result.summary;
  const interval=useMemo(()=>nullOpen?blockInterval(result.trades.map(t=>bracket?t.netR:t.netPct)):null,[result.trades,bracket,nullOpen]);
  const nullResult=useMemo(()=>nullOpen&&valid&&ready?matchedNull(bars,events,options):null,[nullOpen,bars,events,inputs,side,exit,span,valid,ready,funding]);

  const same=valid&&preset&&historySymbol===preset.pair&&timeframe===preset.tf&&(params.trigger||'price')==='price'&&id===preset.indicator&&exit===preset.exitMode&&side===preset.side&&
    (!timed||+inputs.holding===preset.holding)&&(!bracket||(+inputs.stopPct===preset.stopPct&&+inputs.targetPct===preset.targetPct))&&+inputs.feePct===preset.feePct&&+inputs.slippagePct===preset.slippagePct&&
    definitions.every(([k,,v])=>+(params[k]??v)===(preset.parameters[k]??v));
  const stressed=same?simulate({...options,feePct:2*inputs.feePct,slippagePct:2*inputs.slippagePct}).summary:null;
  const matches=same&&!incomplete&&s.count===preset.n&&Math.abs(s.totalNetPct-preset.net_pp)<1e-6&&Math.abs(stressed.totalNetPct-preset.stress_pp)<1e-6;
  const comparisons=timed?HOLDING_PERIODS.map(holding=>simulate({...options,holding})):[];
  function apply(){
    const ids=JSON.parse(localStorage.getItem('crl-enabled-indicators')||'["ema"]');
    const all=JSON.parse(localStorage.getItem('crl-indicator-settings')||'{}');
    const normalized=Object.fromEntries(definitions.map(([key,,base])=>[key,Number(params[key]??base)]));
    all[id]={...all[id],...normalized,trigger:params.trigger||'price',source:'close',higher:''};
    localStorage.setItem('crl-enabled-indicators',JSON.stringify([...new Set([...ids,id])]));
    localStorage.setItem('crl-indicator-settings',JSON.stringify(all));
    selectRule(id,all[id],strategyOptions({...inputs,exitMode:exit,side,markerMode:'fills'}));
    window.dispatchEvent(new CustomEvent('plot-signal',{detail:{id,parameters:all[id]}}));
  }
  const applied=active?.id===id&&JSON.stringify(strategyOptions(active.strategy))===JSON.stringify(strategyOptions({...inputs,exitMode:exit,side,markerMode:'fills'}))&&(params.trigger||'price')===(active.parameters.trigger||'price')&&definitions.every(([key,,base])=>+(params[key]??base)===+(active.parameters[key]??base));
  if(!ready)return null;
  return <section className="signal-lab" aria-label="Signal backtesting research">
    <div className="rule-heading"><strong>{isDemo?'Synthetic data · ':''}{historySymbol?historySymbol+' · ':''}{timeframe} · {bars.length.toLocaleString()} closed {historySymbol?'historical':'replay'} bars</strong>
      <button disabled={!valid||applied} onClick={apply}>{applied?'On chart':historySymbol?'Apply rule to charts':'Show signals on chart'}</button>
    </div>
    {preset&&<p className="signal-context" role="status" data-testid="preset-check">
      <strong>{!same?'Settings changed':incomplete?'Incomplete history':matches?'Matches notebook':'Different from notebook'}</strong>
      {' · '}{preset.kind} · {preset.passed?'passed screen':'diagnostic only'} · expected {preset.n} closed trades, {fmt(preset.net_pp,' pp')} net, {fmt(preset.stress_pp,' pp')} at 2× costs.
      {!preset.n&&<> No closed trades to assess.</>}
      {same&&<> Research at 2× costs: {fmt(stressed.totalNetPct,' pp')}.</>}
    </p>}
    <div className="signal-controls">
      <label>Indicator<select aria-label="Backtest signal" value={id} onChange={e=>{const v=e.target.value;pick(v);if(FIXED_RULES.includes(v)){setSide("long");setExit("opposite")}}}>
        {menu}
      </select></label>
      {id==='kalman'&&<label>Kalman rule<select value={params.trigger||'price'}
        onChange={e=>edit({...settings,kalman:{...params,trigger:e.target.value}})}>
        {Object.entries(kalmanModes).map(([value,title])=><option key={value} value={value}>{title}</option>)}
      </select></label>}
      <label>Direction<select aria-label="Signal direction" value={side} onChange={e=>setSide(e.target.value)}>
        <option value="both">Long & short</option><option value="long">Long only</option><option value="short">Short only</option>
      </select></label>
      <label>Exit method<select aria-label="Signal exit method" value={exit} onChange={e=>setExit(e.target.value)}>
        <option value="opposite">Opposite signal</option><option value="time">Fixed bars</option>
        <option value="bracket">TP / SL only</option><option value="tp-sl">TP / SL or bar limit</option>
      </select></label>
      {definitions.map(input(params,v=>edit({...settings,[id]:v})))}
    </div>
    {fixed&&<p className="signal-context">Source benchmark uses Long only and Opposite signal. Other directions or exits are local experiments.</p>}
    <div className="rule-description"><strong>{rule.mode} · {names[id]}</strong> {rule.description}
      {' '}<a href={rule.url} target="_blank" rel="noreferrer">Method reference</a>
      {id==='kalman'&&<p>The filter starts from the preceding close for each window. Higher Q/R reacts faster.</p>}
      <p>{rule.mode==='Experimental'?'Local hypothesis. The source covers a related concept, not this combined rule.':'Local implementation of a published method. Results have not been independently replicated.'}</p>
    </div>
    <div className="signal-controls">{fields.map(input(inputs,setInputs))}</div>
    {!valid?<p role="alert">{invalidFields.map(([key,label,,min,max])=>label+': '+min+'–'+max+(integer(key)?' (whole numbers)':'')).join(' · ')}{id==='macd'&&!(+params.fast<+params.slow)?' Fast EMA must be shorter than slow EMA.':''}</p>:<>
      <p className="signal-context">In sample {inputs.split}% ({splitIndex.toLocaleString()} bars) · Out of sample {100-inputs.split}% ({(bars.length-splitIndex).toLocaleString()} bars). {splitIndex>0&&splitIndex<bars.length?'Out of sample starts '+when(bars[splitIndex].time)+' UTC. ':''}This changes the Performance breakdown, not the full-period totals or trading rules.</p>
      <p className="signal-context">BUY and SELL mark closed-bar decisions. Entry at the next open. One position at a time. The preview includes signals skipped by position and direction filters. Charts share the rule, direction, exits, holding and costs when applied; chart strategy fills use its own visible closed bars. {historySymbol?'Applying this rule does not change the chart market, timeframe or replay cursor. ':''}Live uses its own market and bars.
        {' '}{exit==='opposite'?'Exit at the open after an opposite signal. Reverse only when the selected direction allows it.':
        timed?inputs.holding+' × '+timeframe+' = '+duration(+inputs.holding,timeframe)+(bracket?' maximum. TP or SL may exit earlier.':' from entry open through the final close.'):'No bar limit. Only a stop or target closes a trade.'}
        {bracket?' If both levels are reached within one candle, the stop wins unless the opening price already triggered an exit.':''}
        {' '}Indicator periods count historical bars. Fees apply to both fills. Funding is included only when local rate data are available. Liquidation is excluded.</p>
      <p className="signal-context">{bars.length?('Full sample · '+when(bars[0].time)+' → '+when(bars.at(-1).time+span)+' UTC (end exclusive). '):''}Avg net / trade = sum of realized net returns after fees, slippage and available funding ÷ closed trades. Open positions are excluded.</p>
      <div className="signal-stat-row">
        {[['Closed trades',s.count],['Win rate',pct(s.winRate)],['Avg net / trade',pct(s.avgReturn)],['Net sum',s.count?fmt(s.totalNetPct,' pp'):'—'],
          ['Profit factor',fmt(s.profitFactor)],['Max drawdown',s.count?fmt(s.maxDrawdown,' pp'):'—']].map(([label,value])=>
          <div className="signal-stat" key={label}><small>{label}</small><strong>{value}</strong></div>)}
      </div>
      <p className="signal-context">{events.length} signals · {result.skipped} ignored while in a position · {result.open?(result.open.dir>0?'Long':'Short')+' still open':result.pending?'Waiting for next open':'No outstanding position'} · {result.gaps} interrupted by gaps.
        {!s.count&&(events.length?' No completed trade yet. Only closed trades enter the metrics.':' No confirmed signal in this window.')}
        {' '}Average time held {s.count?duration(Math.round(s.avgBars*span/60000),'1m'):'—'}{bracket?' (exit bar counted in full except opening gaps)':''}.
        {s.count<30?' Fewer than 30 closed trades. Treat estimates cautiously.':''}</p>
      <SignalPreview bars={bars} markers={events} overlay={overlay}/>
      <Curves trades={result.trades}/>
      <Summary result={result}/>
      <p className="signal-context">Returns in percentage points (pp) are additive. Sharpe per trade divides mean net return by sample standard deviation with zero benchmark, without annualization. Out of sample uses the last {100-inputs.split}% of bars. Trades spanning the split are excluded from both subsets. Changing settings after viewing results can bias them.</p>
      <details className="metric-guide"><summary>Trade history · {s.count} closed</summary>
        <div className="signal-table-wrap"><table className="signal-table" aria-label="Signal trades"><thead><tr>
          {['Side','Entry UTC','Entry price','Exit bar UTC','Exit price','Reason','Bars','Gross','Fee','Net'].map(v=><th key={v}>{v}</th>)}
        </tr></thead><tbody>{result.trades.slice().reverse().map(t=><tr key={t.entryTime}>
          <td>{t.direction}</td><td>{when(t.entryTime)}</td><td>{+t.entry.toPrecision(8)}</td><td>{when(bars[t.exitIndex].time)}</td>
          <td>{+t.exit.toPrecision(8)}</td><td>{t.reason}</td><td>{t.bars}</td><td>{pct(t.grossPct)}</td><td>{pct(t.costPct)}</td><td>{pct(t.netPct)}</td>
        </tr>)}</tbody></table></div></details>
      <MetricGuide/>
      {timed&&<><h3>Holding period comparison · {timeframe}</h3>
        <div className="signal-table-wrap"><table className="signal-table" aria-label="Holding comparison">
          <thead><tr>{['Holding','Duration','Trades','Win rate','Avg net','Profit factor','Max DD (pp)','OOS trades','OOS avg net'].map(v=><th key={v}>{v}</th>)}</tr></thead>
          <tbody>{comparisons.map(r=><tr key={r.holding} className={r.holding===+inputs.holding?'active':''}>
            <td>{r.holding} {r.holding===1?'candle':'candles'}</td><td>{duration(r.holding,timeframe)}</td>
            <td>{r.summary.count}</td><td>{pct(r.summary.winRate)}</td><td>{pct(r.summary.expectancy)}</td><td>{fmt(r.summary.profitFactor)}</td><td>{r.summary.count?fmt(r.summary.maxDrawdown):'—'}</td>
            <td>{r.oos.count}</td><td>{pct(r.oos.expectancy)}</td>
          </tr>)}</tbody></table></div></>}
    </>}
    {valid&&<details className="metric-guide" onToggle={e=>setNullOpen(e.currentTarget.open)}><summary>Risk, open P&amp;L and random-entry baseline</summary>
      <p>Marked net (pp) {fmt(result.totalMarkedPct)} · Open net (pp) {fmt(result.endNetPct)} · 1× compounded equity {pct(result.equityReturnPct)} · Equity drawdown at closes {pct(result.equityDDPct)} · Adverse OHLC drawdown estimate {pct(result.adverseDDPct)} · Worst MAE {pct(result.worstMAEPct)}.</p>
      <p>{bracket?'Avg net R (net divided by initial stop distance) '+fmt(s.avgNetR):'No initial fixed stop: R is undefined. Avg net % '+fmt(s.avgReturn)} · 95% circular-block interval {interval?interval.map(v=>fmt(v)).join(' to '):'insufficient trades'}. Descriptive after selection.</p>
      <p>{fundingStatus?.complete?'Funding included using the last available closed TF price as a mark proxy.':'Funding history absent/incomplete; reported costs may omit funding.'} Funding cost {fmt(result.fundingPct,' pp')}. No liquidation model. Warm-up {warmup.length} preceding bars.</p>
      {nullResult&&<p>Random entry ({nullResult.trials} repetitions, same month, signal directions and exit/cost settings; trade counts may differ): median {fmt(nullResult.median,' pp')} · 5–95% range {fmt(nullResult.low)} to {fmt(nullResult.high)} · actual minus median {fmt(result.totalMarkedPct-nullResult.median,' pp')}. Exploratory, not corrected for repeated UI searches.</p>}
    </details>}
    <details className="metric-guide" onToggle={e=>toggle(e.currentTarget.open)}><summary>Forward returns</summary>
      {raw&&<Evaluation {...{candles,timeframe,isDemo}}/>}
    </details>
  </section>;
}
