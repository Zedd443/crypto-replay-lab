import React,{useEffect,useRef,useState,useMemo} from 'react';
import {createChart,CandlestickSeries} from 'lightweight-charts';
import {aggregateClosed} from './conditions.js';
import {TF_MILLISECONDS as widths} from './ghostScenario.js';
import {palette,preferences} from './Settings.jsx';
import {calculateIndicator} from './indicators.js';
import {LineSeries} from 'lightweight-charts';

function Companion({main,mainSeries,bars,tf,index,choices}){
 const host=useRef(),peer=useRef(),series=useRef(),overlay=useRef();
 const [interval,choose]=useState(()=>localStorage.getItem('comparison:'+tf+':'+index));
 const current=choices.includes(interval)?interval:choices[index];
 const rows=useMemo(()=>aggregateClosed(bars,tf,current),[bars,tf,current]);
 const last=rows.at(-1);
 useEffect(()=>{
   const options=palette();
   const chart=createChart(host.current,{autoSize:true,...options.chart});
   peer.current=chart;
   series.current=chart.addSeries(CandlestickSeries,options.series);
   overlay.current=chart.addSeries(LineSeries,{lineWidth:1,color:'#e3ac55',priceLineVisible:false,lastValueVisible:false});
   return ()=>chart.remove();
 },[]);
 useEffect(()=>{
   series.current.setData(rows.map(b=>({...b,time:b.time/1000})));
   overlay.current.setData(calculateIndicator('ema',rows).series[0].points);
 },[rows]);
 useEffect(()=>{
   const chart=peer.current,primary=main.current;
   if(!primary||!rows.length)return;
   if(!preferences().sync){chart.timeScale().fitContent();return}
   let lock=false;
   function pair(a,b,target,span){
     const cross=e=>{
       if(lock)return;
       lock=true;
       try{
         if(!e.time){b.clearCrosshairPosition();return}
         const data=target.data();
         const point=data.findLast(p=>p.time<=e.time&&Number.isFinite(p.close));
         if(point&&e.time-point.time<span/1000)b.setCrosshairPosition(point.close,point.time,target);
         else b.clearCrosshairPosition();
       }finally{lock=false}
     };
     const sync=range=>{
       if(!range||lock||range.from>=range.to)return;
       const prev=b.timeScale().getVisibleRange();
       if(!prev||prev.from===range.from&&prev.to===range.to)return;
       lock=true;
       try{b.timeScale().setVisibleRange(range)}finally{lock=false}
     };
     a.subscribeCrosshairMove(cross);
     a.timeScale().subscribeVisibleTimeRangeChange(sync);
     return {sync,stop(){a.unsubscribeCrosshairMove(cross);a.timeScale().unsubscribeVisibleTimeRangeChange(sync)}};
   }
   const forward=pair(primary,chart,series.current,widths[current]);
   forward.sync(primary.timeScale().getVisibleRange());
   // Time follows the main chart only. Avoid oscillating range rounding across grids.
   const reverse=e=>{
     if(lock)return;lock=true;
     try{
       const point=mainSeries.current?.data().find(p=>p.time===e.time);
       if(point)primary.setCrosshairPosition(point.close??point.value,e.time,mainSeries.current);
       else primary.clearCrosshairPosition();
     }finally{lock=false}
   };
   chart.subscribeCrosshairMove(reverse);
   return ()=>{forward.stop();chart.unsubscribeCrosshairMove(reverse)};
 },[main,mainSeries,current,!!rows.length]);
 return <div className="comparison">
   <label>Closed only <select aria-label={'Comparison interval '+(index+1)} value={current} onChange={e=>{choose(e.target.value);localStorage.setItem('comparison:'+tf+':'+index,e.target.value)}}>
     {choices.map(t=><option key={t}>{t}</option>)}
   </select> {last?'C '+last.close+' · EMA 50':'Waiting for a full interval'}</label>
   <div ref={host}/>
 </div>;
}
export default function Compare({main,mainSeries,bars,tf,count}){
 const choices=Object.keys(widths).filter(t=>widths[t]>widths[tf]&&widths[t]%widths[tf]===0).sort((a,b)=>widths[a]-widths[b]);
 return <>{choices.slice(0,count-1).map((_,i)=><Companion key={tf+i} {...{main,mainSeries,bars,tf,choices,index:i}}/>)}
 {choices.length<count-1&&<p className="muted">No further compatible higher intervals.</p>}</>;
}
