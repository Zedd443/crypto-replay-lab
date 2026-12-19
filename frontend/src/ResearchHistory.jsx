import React,{useEffect,useRef,useState} from 'react';
import SignalLab from './SignalLab.jsx';
import {TF_MILLISECONDS} from './ghostScenario.js';
const day=86400000;
const date=ms=>new Date(ms).toISOString().slice(0,10);
const time=ms=>new Date(ms).toISOString().slice(0,16).replace('T',' ');
const base=ms=>Object.keys(TF_MILLISECONDS).find(k=>TF_MILLISECONDS[k]===ms)||ms/60000+'m';
async function get(params,signal){
 const r=await fetch('/api/research/history?'+new URLSearchParams(params),{signal});
 if(!r.headers.get('content-type')?.includes('application/json')){
   throw Error('Research API returned '+r.status+' instead of JSON. Restart the Flask backend after git pull, then reload the page. If this persists, check the backend terminal.');
 }
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'History unavailable');
 return data;
}
export default function ResearchHistory({datasets,session,candles,timeframe,isDemo,blind}){
 const [source,select]=useState('replay'),[meta,setMeta]=useState(null),[tf,setTf]=useState('1h');
 const [start,setStart]=useState(''),[end,setEnd]=useState(''),[data,setData]=useState(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef(null);
 const historical=source!=='replay';
 const current=datasets.find(d=>d.id===session?.dataset_id);
 useEffect(()=>{
   setMeta(null);setData(null);setError('');setBusy(false);
   if(!historical)return;
   const c=new AbortController();request.current=c;setBusy(true);
   get({dataset_id:source},c.signal).then(m=>{
      if(c.signal.aborted)return;
      setMeta(m);setStart(date(m.first_ms));setEnd(date(m.end_ms-1));
      setTf(old=>TF_MILLISECONDS[old]%m.base_ms===0?old:base(m.base_ms));
   }).catch(e=>{if(!c.signal.aborted)setError(e.message)}).finally(()=>{if(!c.signal.aborted)setBusy(false)});
   return ()=>{c.abort();request.current?.abort()};
 },[source]);
 const load=async()=>{
   request.current?.abort();
   const c=new AbortController();request.current=c;setBusy(true);setData(null);setError('');
   try{
     const d=await get({dataset_id:source,tf,start:Date.parse(start),end:Date.parse(end)+day},c.signal);
     if(!c.signal.aborted)setData(d);
   }catch(e){if(!c.signal.aborted)setError(e.message)}
   finally{if(!c.signal.aborted)setBusy(false)}
 };
 const valid=meta&&start&&end&&start<=end&&Number.isFinite(Date.parse(start))&&Number.isFinite(Date.parse(end));
 const matching=data&&data.dataset_id===source&&data.timeframe===tf&&data.start===Date.parse(start)&&data.end===Date.parse(end)+day;
 const closed=candles.filter(c=>c.complete);
 return <>
   <div className="research-history" aria-label="Research data selection">
     <label>Research dataset<select aria-label="Research dataset" value={source} onChange={e=>select(e.target.value)}>
       <option value="replay">Replay window · {blind?'Hidden asset':current?.symbol||'Current session'}</option>
       {!blind&&[...datasets].sort((a,b)=>a.symbol.localeCompare(b.symbol)||Number(Boolean(b.source_label?.startsWith('Monthly Parquet')))-Number(Boolean(a.source_label?.startsWith('Monthly Parquet')))).map(d=><option key={d.id} value={d.id}>{d.symbol} · {base(d.base_ms)} · {d.is_demo?'SYNTHETIC':d.source_label||(d.id.startsWith('raw:')?'Local Parquet':d.candles?.toLocaleString()+' bars')}</option>)}
     </select></label>
     {historical&&<><label>Research timeframe<select aria-label="Research timeframe" value={tf} onChange={e=>setTf(e.target.value)}>
       {Object.keys(TF_MILLISECONDS).sort((a,b)=>TF_MILLISECONDS[a]-TF_MILLISECONDS[b]).filter(t=>meta&&TF_MILLISECONDS[t]%meta.base_ms===0).map(t=><option key={t}>{t}</option>)}
     </select></label>
     <label>From (UTC)<input aria-label="Research from UTC" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
     <label>Through (UTC)<input aria-label="Research through UTC" type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label>
     <button className="accent" disabled={busy||!valid} onClick={load}>{busy?'Loading…':'Load history'}</button></>}
   </div>
   {error&&<p role="alert" className="alert">{error}</p>}
   {!historical?<p className="signal-context">{!blind&&closed.length?time(closed[0].time)+' → '+time(closed.at(-1).time+TF_MILLISECONDS[timeframe])+' UTC · ':''}Replay window (up to 1,200 chart bars). Choose a separate dataset to test a full historical date range. Replay trade and drawing analytics stay tied to the session.</p>:
     <p className="signal-context">Independent historical research · may include data beyond the replay clock. Replay orders and cursor are unchanged. {meta&&'Available '+date(meta.first_ms)+' through '+date(meta.end_ms-1)+' UTC. Dates include the entire last day.'}</p>}
   {historical?(matching?<><p className="signal-context" role="status">{data.symbol} · {data.timeframe} · {data.candles.length.toLocaleString()} / {data.expected.toLocaleString()} expected complete bars · {time(data.start)} → {time(data.end)} UTC (end exclusive). {data.missing>0&&'Missing or incomplete buckets: '+data.missing.toLocaleString()+'. Check coverage before comparing results.'}</p>
     {!data.candles.length&&<p>No complete candles in the selected range. Check the imported dataset.</p>}</>:
     <p className="pattern-empty">{busy?'Loading dataset…':'Select dates and load history. Missing market? Import its historical data from Data.'}</p>):null}
   <SignalLab candles={historical?(matching?data.candles:[]):candles} timeframe={historical?tf:timeframe}
     isDemo={historical?Boolean(data?.is_demo):isDemo} historySymbol={historical?data?.symbol:undefined}
     ready={!historical||Boolean(matching&&data.candles.length)}/>
 </>;
}
