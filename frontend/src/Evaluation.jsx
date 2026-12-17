import React,{useMemo,useState} from 'react';
import {studies} from './studies.js';
import {evaluate} from './evaluation.js';
import {TF_MILLISECONDS} from './ghostScenario.js';
const fmt=x=>Number.isFinite(x)?x.toFixed(3):'—';
export default function Evaluation({candles,timeframe}){
 const [id,pick]=useState('roc'),[peer,compare]=useState('parkinson');
 const [n,period]=useState(20),[fee,cost]=useState(5);
 const out=useMemo(()=>evaluate(candles,id,peer,n,fee,TF_MILLISECONDS[timeframe]),[candles,timeframe,id,peer,n,fee]);
 const options=Object.values(studies).map(s=><option key={s.id} value={s.id}>{s.name}</option>);
 return <section className="evaluation">
  <div className="toolbar">
    <label>Study <select value={id} onChange={e=>pick(e.target.value)}>{options}</select></label>
    <label>Compare <select value={peer} onChange={e=>compare(e.target.value)}>{options}</select></label>
    <label>Period <select value={n} onChange={e=>period(+e.target.value)}>{[10,14,20,30,50,100].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Fee bps / side <input type="number" min="0" max="100" value={fee} onChange={e=>cost(Math.max(0,Math.min(100,+e.target.value)))}/></label>
  </div>
  <p>Last {out.n} paired values · Pearson {fmt(out.pearson)} · Spearman {fmt(out.spearman)} · Top quintile Jaccard {fmt(out.overlap)}</p>
  <p>Walk-forward · Test final 40% of confirmed bars · Prior 30–250 valid values set quintile thresholds. Each row uses separate non-overlapping trades from next open to horizon close.</p>
  <div className="orders-table"><table><thead><tr>{['Bars','N','Rank IC','All %','Top % (n)','Bottom % (n)','Uptrend %','Downtrend %'].map(x=><th key={x}>{x}</th>)}</tr></thead>
  <tbody>{out.results.map(r=><tr key={r.h}><td>{r.h}</td><td>{r.n}</td><td>{fmt(r.ic)}</td><td>{fmt(r.base)}</td><td>{fmt(r.upper)} ({r.u})</td><td>{fmt(r.lower)} ({r.l})</td><td>{fmt(r.bull)}</td><td>{fmt(r.bear)}</td></tr>)}</tbody></table></div>
  <p>Mean long return after fees. Trend uses the prior 20-bar change. Missing values indicate insufficient data or zero variance. Horizons share observations. Repeated comparisons increase false discoveries. No significance claim.</p>
 </section>;
}
