import React,{useMemo,useState} from 'react';
import {studies} from './studies.js';
import {evaluate} from './evaluation.js';
import {TF_MILLISECONDS} from './ghostScenario.js';
import {duration} from './holding.js';
import MetricGuide from './MetricGuide.jsx';

const fmt=(x,unit='')=>Number.isFinite(x)?x.toFixed(3)+unit:'—';
const groups={all:'All samples',upper:'Top 20%',lower:'Bottom 20%',bull:'Uptrend',bear:'Downtrend'};
const options=Object.values(studies).map(s=><option key={s.id} value={s.id}>{s.name}</option>);
export default function Evaluation({candles,timeframe,isDemo}){
 const [id,pick]=useState('roc'),[peer,compare]=useState('');
 const [n,period]=useState(20),[fee,cost]=useState('0.05');
 const [group,selectGroup]=useState('upper');
 const valid=fee!==''&&+fee>=0&&+fee<=1;
 const out=useMemo(()=>valid?evaluate(candles,id,peer,n,+fee,TF_MILLISECONDS[timeframe]):null,
   [candles,timeframe,id,peer,n,fee,valid]);
 return <section className="evaluation">
  <div className="toolbar">
    <label>Study <select aria-label="Study" value={id} onChange={e=>{pick(e.target.value);if(peer===e.target.value)compare('')}}>{options}</select></label>
    <label>Lookback (bars) <select value={n} onChange={e=>period(+e.target.value)}>{[10,14,20,30,50,100].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Fee % per side <input type="number" min="0" max="1" step="any" value={fee} onChange={e=>cost(e.target.value)}/></label>
  </div>
  {!valid?<p role="alert">Enter a fee from 0% to 1% per side.</p>:<>
  <p>{isDemo&&<strong className="warning">Synthetic data · </strong>}<strong>{timeframe} candles</strong> · Lookback sets the indicator window. Holding counts future candles from the next open through the last close. Flat round-trip fee {fmt(2*fee,'%')}.</p>
  <h3>Average net long return per sample</h3>
  <div className="orders-table"><table><thead><tr>{['Holding','Duration','Samples','Rank IC','All %','Top 20% (n)','Bottom 20% (n)','Uptrend %','Downtrend %'].map(x=><th key={x}>{x}</th>)}</tr></thead>
  <tbody>{out.results.map(r=><tr key={r.h}><td>{r.h} {r.h===1?'bar':'bars'}</td><td>{duration(r.h,timeframe)}</td><td>{r.n}</td><td>{fmt(r.ic)}</td><td>{fmt(r.base)}</td><td>{fmt(r.upper)} ({r.u})</td><td>{fmt(r.lower)} ({r.l})</td><td>{fmt(r.bull)}</td><td>{fmt(r.bear)}</td></tr>)}</tbody></table></div>
  <p>Top and bottom use the highest and lowest study readings relative to the previous 30–250 valid values. Parentheses show sample counts. Both groups measure long returns.</p>
  <div className="result-heading"><h3>Profit and drawdown</h3>
    <label>Entry group <select value={group} onChange={e=>selectGroup(e.target.value)}>
      {Object.entries(groups).map(([value,title])=><option key={value} value={value}>{title}</option>)}
    </select></label></div>
  <div className="orders-table"><table><thead><tr>{['Holding','Samples','Win rate','Avg net','Sum (pp)','Profit factor','Max drawdown (pp)'].map(x=><th key={x}>{x}</th>)}</tr></thead>
  <tbody>{out.results.map(r=>{
    const s=r.stats[group];
    return <tr key={r.h}><td>{duration(r.h,timeframe)}</td><td>{s.count}</td><td>{fmt(s.winRate,'%')}</td><td>{fmt(s.average,'%')}</td><td>{fmt(s.total)}</td><td>{fmt(s.profitFactor)}</td><td>{fmt(s.dd)}</td></tr>;
  })}</tbody></table></div>
  <p>Sum and drawdown use percentage points (pp) without compounding. A few samples can give misleading results.</p>
  <MetricGuide/>
  <details className="metric-guide"><summary>How the samples and Rank IC work</summary>
    <p>Only the last 40% of closed bars are tested. Each row samples non-overlapping windows. Rows can share observations. Slippage and funding are excluded. Uptrend means the close is at least as high as 20 bars earlier.</p>
    <p>Rank IC measures how closely study ranks track later return ranks. Positive values mean higher readings tended to precede higher returns. It ranges from −1 to +1. A dash means insufficient data or no variation. Testing many settings can produce chance findings.</p>
  </details>
  <details className="metric-guide" onToggle={e=>{if(!e.currentTarget.open)compare('')}}>
    <summary>Compare indicators (optional)</summary>
    <p>Check whether two studies give similar readings. This comparison never changes the returns above.</p>
    <label>Second study <select value={peer} onChange={e=>compare(e.target.value)}>
      <option value="">Choose a study</option>{options.filter(o=>o.key!==id)}
    </select></label>
    {peer&&<p>Last {out.n} pairs · Pearson (values) {fmt(out.pearson)} · Spearman (ranks) {fmt(out.spearman)} · Top 20% overlap (intersection / union) {fmt(out.overlap)}</p>}
  </details>
  </>}
 </section>;
}
