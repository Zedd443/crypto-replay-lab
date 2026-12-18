import React,{useRef,useEffect} from 'react';
import {createChart,CandlestickSeries,LineSeries,createSeriesMarkers} from 'lightweight-charts';
import {palette} from './Settings.jsx';

export default function SignalPreview({bars,markers,overlay}){
  const host=useRef(),refs=useRef();
  useEffect(()=>{
    const colors=palette();
    const chart=createChart(host.current,{autoSize:true,...colors.chart});
    const price=chart.addSeries(CandlestickSeries,colors.series);
    const line=chart.addSeries(LineSeries,{lineWidth:2,color:'#eebb65',priceLineVisible:false,lastValueVisible:false});
    const arrows=createSeriesMarkers(price,[]);
    refs.current={chart,price,line,arrows};
    return ()=>{arrows.detach();chart.remove()};
  },[]);
  useEffect(()=>{
    const {chart,price,line,arrows}=refs.current;
    price.setData(bars.map(b=>({...b,time:b.time/1000})));
    const precision=Math.min(10,Math.max(2,5-Math.floor(Math.log10(bars.at(-1)?.close||1))));
    price.applyOptions({priceFormat:{type:'price',precision,minMove:10**-precision}});
    line.setData(overlay||[]);
    arrows.setMarkers(markers);
    if(bars.length)chart.timeScale().setVisibleLogicalRange({from:Math.max(0,bars.length-105),to:bars.length+3});
  },[bars,markers,overlay]);
  return <div className="rule-preview" ref={host} aria-label="Confirmed signals on replay candles"/>;
}

export function Curves({trades}){
  if(!trades.length)return null;
  const equity=[0],drops=[0];
  let peak=0;
  for(const trade of trades){
    const total=equity.at(-1)+trade.netPct;
    peak=Math.max(peak,total);equity.push(total);drops.push(total-peak);
  }
  return <div className="rule-curves">{[equity,drops].map((values,k)=>{
    const min=Math.min(...values),max=Math.max(...values);
    const y=v=>6+80*(max-v)/(max-min||1);
    const title=k?'Drawdown from peak':'Cumulative net return';
    return <figure key={title}><figcaption>{title} · {(k?min:values.at(-1)).toFixed(2)} pp {k?'worst':'total'}</figcaption>
      <svg viewBox="0 0 500 92" preserveAspectRatio="none" role="img" aria-label={title}>
        <path d={'M0 '+y(0)+'h500'} stroke="currentColor" opacity=".3"/>
        <polyline fill="none" stroke={k?'#ee7282':'#28bcaa'} strokeWidth="2" vectorEffect="non-scaling-stroke"
          points={values.map((v,i)=>[i*500/trades.length,y(v)].join(',')).join(' ')}/>
      </svg><small>Start → {trades.length} closed trades · equal entry size</small>
    </figure>;
  })}</div>;
}
