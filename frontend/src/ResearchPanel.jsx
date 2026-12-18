import MetricGuide from './MetricGuide.jsx';
import Evaluation from './Evaluation.jsx';
import React,{useMemo,useState} from 'react';
import {analyzeDrawings,evaluateTrades,structureSnapshot} from './research.js';
import SignalLab from './SignalLab.jsx';
import AssessmentPanel from './AssessmentPanel.jsx';

const fmt=v=>v==null||!Number.isFinite(v)?'—':v.toLocaleString(undefined,{maximumFractionDigits:3});
const pct=v=>v==null?'—':v.toFixed(1)+'%';
function Sparkline({values}){
  if(!values.length)return <div className="empty-spark">No closed trades</div>;
  const padded=[0,...values],lo=Math.min(...padded),hi=Math.max(...padded),span=Math.max(hi-lo,1e-9);
  const points=padded.map((v,i)=>`${(i/Math.max(1,padded.length-1)*340).toFixed(1)},${(85-(v-lo)/span*70).toFixed(1)}`).join(' ');
  return <svg className="equity-sparkline" viewBox="0 0 340 100" role="img" aria-label="Cumulative gross PnL by completed trade">
    <line x1="0" y1="85" x2="340" y2="85" stroke="#35435a" strokeDasharray="3 5"/>
    <polyline fill="none" stroke={values.at(-1)>=0?'#3acaa6':'#ee8486'} strokeWidth="2.4" points={points}/>
  </svg>;
}
export default function ResearchPanel({orders,drawings,candles,session,timeframe,isDemo,activeSignal,selectedDrawing,onSelectDrawing}){
  const [tab,setTab]=useState('trades');
  const result=useMemo(()=>evaluateTrades(orders),[orders]);
  const readings=useMemo(()=>analyzeDrawings(drawings,candles),[drawings,candles]);
  const structure=useMemo(()=>structureSnapshot(candles),[candles]);
  return <section className="research-panel" aria-label="Trade analytics and drawing research">
    <div className="research-tabs">
      <strong>RESEARCH DESK</strong>
      <button className={tab==='evaluate'?'active':''} onClick={()=>setTab('evaluate')}>Forward returns</button>
      <button className={tab==='trades'?'active':''} onClick={()=>setTab('trades')}>Trade analytics</button>
      <button className={tab==='patterns'?'active':''} onClick={()=>setTab('patterns')}>Drawing & pattern reader</button>
      <button className={tab==='signals'?'active':''} onClick={()=>setTab('signals')}>Signal backtest</button>
      <button className={tab==='assessments'?'active':''} onClick={()=>setTab('assessments')}>Drawing assessments</button>
      <span className="muted">Session only · {session?.contaminated?'rewind contaminated':'replay-visible'}</span>
    </div>
    {tab==='evaluate'?<Evaluation candles={candles} timeframe={timeframe} isDemo={isDemo}/>:tab==='assessments'?<AssessmentPanel session={session} timeframe={timeframe} drawings={drawings}
      selectedDrawing={selectedDrawing} onSelectDrawing={onSelectDrawing} isDemo={isDemo}/>:tab==='signals'?<SignalLab candles={candles} timeframe={timeframe} isDemo={isDemo}
      activeSignal={activeSignal}/>:tab==='trades'?<>
      <div className="metrics-grid">
        <div><small>Closed trades</small><strong>{result.count}</strong></div>
        <div><small>Win rate</small><strong>{pct(result.winRate)}</strong></div>
        <div><small>Profit factor</small><strong>{fmt(result.profitFactor)}</strong></div>
        <div><small>Gross P&L (USDT)</small><strong className={result.grossPnl<0?'negative':'positive'}>{fmt(result.grossPnl)}</strong></div>
        <div><small>Avg gross / trade (USDT)</small><strong>{fmt(result.expectancy)}</strong></div>
        <div><small>Max gross drawdown (USDT)</small><strong>{fmt(result.maxDrawdown)}</strong></div>
      </div>
      <MetricGuide unit="USDT" net={false}/>
      <div className="research-bottom">
        <div className="equity-display">
          <span className="rail-title">GROSS EQUITY CURVE</span>
          <Sparkline values={result.equity}/>
          <small>Only completed trades; excludes fees, funding, slippage and liquidation.</small>
        </div>
        <div className="analytics-details">
          <span className="rail-title">TRADE BREAKDOWN</span>
          <div><span>Wins / losses</span><b>{result.wins} / {result.losses}</b></div>
          <div><span>Average win / loss</span><b>{fmt(result.avgWin)} / {fmt(result.avgLoss)}</b></div>
          <div><span>Open PnL (mark)</span><b>{fmt(result.unrealized)}</b></div>
          {result.bySide.map(x=><div key={x.side}><span>{x.side.toUpperCase()} · {x.n} trades</span><b>{pct(x.wr)} WR</b></div>)}
        </div>
      </div>
    </>:<>
      <div className="structure-readout">
        <div><small>MARKET STRUCTURE</small><strong>{structure.regime}</strong></div>
        <div><small>Last confirmed swings</small><strong>{structure.high||'—'} / {structure.low||'—'}</strong></div>
        <div><small>Pivot levels</small><strong>{structure.lastHigh?.toFixed(4)||'—'} / {structure.lastLow?.toFixed(4)||'—'}</strong></div>
      </div>
      <div className="pattern-intro">Membaca drawing terhadap OHLC replay yang sudah terlihat. Pivot butuh dua candle konfirmasi, event zona baru dihitung setelah gambar dibuat. Ini <strong>bukan</strong> validasi profitabilitas strategi.</div>
      {readings.length?<div className="pattern-cards">{readings.map(x=><article className="pattern-card" key={x.id} style={{borderLeftColor:x.color}}>
        <div className="pattern-heading"><b>{x.label}</b><span>{x.status}</span></div>
        <p>{x.detail}</p>
        <small>{x.seen} candle teramati sesudah dibuat · {x.warning||'Perlu holdout untuk menguji edge'}</small>
      </article>)}</div>:<div className="pattern-empty">Gambar rectangle, Fibonacci, atau Long/Short pada chart untuk melihat analisisnya di sini.</div>}
    </>}
  </section>;
}
