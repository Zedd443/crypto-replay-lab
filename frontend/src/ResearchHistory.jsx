import React,{useEffect,useRef,useState} from 'react';
import {parsePresets} from './optimizerPresets.js';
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
const futures=d=>d.id.startsWith('futures:')&&d.local_current;
const preferred=(items,symbol)=>items.find(d=>futures(d)&&d.symbol===symbol)||items.find(d=>futures(d)&&d.symbol==='BTCUSDT')||items.find(futures);
const label=d=>d.symbol+' · '+base(d.base_ms)+' · '+(d.is_demo?'SYNTHETIC':d.source_label||(d.candles?.toLocaleString()+' bars'));
export default function ResearchHistory({datasets,session,candles,timeframe,isDemo,blind,onRefresh}){
 const [source,select]=useState(()=>preferred(datasets,datasets.find(d=>d.id===session?.dataset_id)?.symbol)?.id||'replay'),[meta,setMeta]=useState(null),[tf,setTf]=useState('1h');
 const [start,setStart]=useState(''),[end,setEnd]=useState(''),[data,setData]=useState(null);
 const [busy,setBusy]=useState(false),[refreshing,setRefreshing]=useState(false),[error,setError]=useState('');
 const request=useRef(null),fileInput=useRef(null);
 const [presets,setPresets]=useState([]),[preset,setPreset]=useState(null),[filter,setFilter]=useState(''),[importError,setImportError]=useState('');
 const visible=presets.filter(p=>p.label.toLowerCase().includes(filter.trim().toLowerCase()));
 async function importFile(e){
   const file=e.target.files[0];e.target.value='';if(!file)return;
   try{
     if(file.size>16000000)throw Error('Preset file is too large.');
     const rows=parsePresets(await file.text());
     setPresets(rows);setFilter('');setPreset(null);setImportError('');
   }catch(err){setImportError(err.message)}
 }
 function choosePreset(value){
   if(value===''){setPreset(null);return}
   const next=presets[Number(value)],item=found.find(d=>d.symbol===next.pair);
   if(!item){setPreset(null);setImportError(next.pair+' is missing. Refresh local futures datasets.');return}
   setImportError('');setPreset(next);select(item.id);
 }

 const historical=source!=='replay';
 const current=datasets.find(d=>d.id===session?.dataset_id);
 const found=datasets.filter(futures).sort((a,b)=>a.symbol.localeCompare(b.symbol));
 const other=datasets.filter(d=>!futures(d)).sort((a,b)=>a.symbol.localeCompare(b.symbol)||a.base_ms-b.base_ms);
 const chosen=datasets.find(d=>d.id===source);
 async function refresh(){
   setRefreshing(true);setError('');
   try{
     const items=await onRefresh();
     const still=items.find(d=>d.id===source);
     if(!still||source==='replay'||(chosen?.id.startsWith('futures:')&&!still.local_current)){
       if(preset&&!items.some(d=>futures(d)&&d.symbol===preset.pair))setPreset(null);
       select(preferred(items,chosen?.symbol||current?.symbol)?.id||still?.id||'replay');
     }
   }catch(e){setError(e.message)}
   finally{setRefreshing(false)}
 }
 useEffect(()=>{
   setMeta(null);setData(null);setError('');setBusy(false);
   if(!historical)return;
   const c=new AbortController();request.current=c;setBusy(true);
   get({dataset_id:source},c.signal).then(m=>{
      if(c.signal.aborted)return;
      setMeta(m);
      if(preset){setStart(preset.start);setEnd(preset.through);setTf(preset.tf);return}
      setStart(date(m.first_ms));setEnd(date(m.end_ms-1));
      setTf(old=>TF_MILLISECONDS[old]%m.base_ms===0?old:base(m.base_ms));
   }).catch(e=>{if(!c.signal.aborted)setError(e.message)}).finally(()=>{if(!c.signal.aborted)setBusy(false)});
   return ()=>{c.abort();request.current?.abort()};
 },[source,preset]);
 const load=async()=>{
   request.current?.abort();
   const c=new AbortController();request.current=c;setBusy(true);setData(null);setError('');
   try{
     const d=await get({dataset_id:source,tf,start:Date.parse(start),end:Date.parse(end)+day,warmup:preset?(preset.warmup??0):800,funding:preset?(preset.funding?1:0):1},c.signal);
     if(!c.signal.aborted)setData(d);
   }catch(e){if(!c.signal.aborted)setError(e.message)}
   finally{if(!c.signal.aborted)setBusy(false)}
 };
 const outside=meta&&start&&end&&(start<date(meta.first_ms)||end>date(meta.end_ms-1));
 const valid=meta&&start&&end&&start<=end&&!outside&&Number.isFinite(Date.parse(start))&&Number.isFinite(Date.parse(end));
 const matching=data&&data.dataset_id===source&&data.timeframe===tf&&data.start===Date.parse(start)&&data.end===Date.parse(end)+day;
 const closed=candles.filter(c=>c.complete);
 return <>
   <div className="research-history" aria-label="Research data selection">
     <label>Research dataset<select aria-label="Research dataset" value={source} onChange={e=>{setPreset(null);select(e.target.value)}}>
       <option value="replay">Replay window · {blind?'Hidden asset':current?.symbol||'Current session'}</option>
       {!blind&&found.length>0&&<optgroup label="Futures 1m · monthly folders">{found.map(d=><option key={d.id} value={d.id}>{d.symbol} · 1m · {d.partition_count} files</option>)}</optgroup>}
       {!blind&&other.length>0&&<optgroup label="Other datasets / previous snapshots">{other.map(d=><option key={d.id} value={d.id}>{label(d)}</option>)}</optgroup>}
     </select></label>
     {historical&&<><label>Research timeframe<select aria-label="Research timeframe" disabled={!!preset} value={tf} onChange={e=>setTf(e.target.value)}>
       {Object.keys(TF_MILLISECONDS).sort((a,b)=>TF_MILLISECONDS[a]-TF_MILLISECONDS[b]).filter(t=>meta&&TF_MILLISECONDS[t]%meta.base_ms===0).map(t=><option key={t}>{t}</option>)}
     </select></label>
     <label>From (UTC)<input aria-label="Research from UTC" disabled={!!preset} type="date" min={meta?date(meta.first_ms):undefined} max={meta?date(meta.end_ms-1):undefined} value={start} onChange={e=>setStart(e.target.value)}/></label>
     <label>Through (UTC)<input aria-label="Research through UTC" disabled={!!preset} type="date" min={meta?date(meta.first_ms):undefined} max={meta?date(meta.end_ms-1):undefined} value={end} onChange={e=>setEnd(e.target.value)}/></label>
     <button className="accent" disabled={busy||!valid} onClick={load}>{busy?'Loading…':'Load history'}</button></>}
   </div>
   <div className="research-catalog"><span>{found.length} local futures 1m markets detected in data/futures.</span>
     {onRefresh&&<button disabled={busy||refreshing} onClick={refresh}>{refreshing?'Refreshing…':'Refresh datasets'}</button>}
     {!blind&&<>
      <input type="file" hidden ref={fileInput} aria-label="Optimizer JSON file" accept=".json" onChange={importFile}/>
      <button disabled={busy} onClick={()=>fileInput.current.click()}>Import optimizer results</button>
      {presets.length>0&&<div className="optimizer-import">
        <input type="search" aria-label="Filter candidates" placeholder="Pair, rule or passed" value={filter} onChange={e=>setFilter(e.target.value)}/>
        <select aria-label="Optimizer candidate" value={preset?.index??''} onChange={e=>choosePreset(e.target.value)}>
          <option value="">Choose a result ({visible.length})</option>
          {presets.filter(p=>p===preset||!filter.trim()||p.label.toLowerCase().includes(filter.trim().toLowerCase())).map(p=><option key={p.index} value={p.index}>{p.label}</option>)}
        </select>
        {preset&&<button onClick={()=>setPreset(null)}>Clear preset</button>}
      </div>}
      {importError&&<span role="alert">{importError}</span>}
     </>}</div>
   {!found.length&&<p className="signal-context">No valid monthly futures OHLCV detected. Expected data/futures/SYMBOL/1m/YYYY-MM.parquet with open_time, OHLC and volume. Restart the updated backend if folders already exist.</p>}
   {outside&&<p role="alert" className="alert">Selected dates exceed the available dataset. Use {date(meta.first_ms)} through {date(meta.end_ms-1)} UTC or select a more recent futures dataset.</p>}
   {error&&<p role="alert" className="alert">{error}</p>}
   {!historical?<p className="signal-context">{!blind&&closed.length?time(closed[0].time)+' → '+time(closed.at(-1).time+TF_MILLISECONDS[timeframe])+' UTC · ':''}Replay window (up to 1,200 chart bars). Choose a separate dataset to test a full historical date range. Replay trade and drawing analytics stay tied to the session.</p>:
     <p className="signal-context">Independent historical research · may include data beyond the replay clock. Replay orders and cursor are unchanged. {meta&&'Available '+date(meta.first_ms)+' through '+date(meta.end_ms-1)+' UTC. Dates include the entire last day.'}</p>}
   {historical?(matching?<><p className="signal-context" role="status">{data.symbol} · {data.timeframe} · {data.candles.length.toLocaleString()} / {data.expected.toLocaleString()} expected complete bars · {time(data.start)} → {time(data.end)} UTC (end exclusive). </p>
     {data.missing>0&&<p role="alert" className="alert">Incomplete coverage: {data.missing.toLocaleString()} missing candles ({(100*data.candles.length/data.expected).toFixed(1)}% available). Metrics below use only available candles and are not comparable to a complete-period backtest.</p>}
     {!data.candles.length&&<p>No complete candles in the selected range. Check the imported dataset.</p>}</>:
     <p className="pattern-empty">{busy?'Loading dataset…':'Select dates and load history. Missing market? Import its historical data from Data.'}</p>):null}
   <SignalLab key={preset?.index??'manual'} preset={preset} warmup={matching?data.warmup:[]} fundingEvents={matching?data.funding:[]} fundingStatus={matching?data.funding_status:null} incomplete={!!data?.missing} candles={historical?(matching?data.candles:[]):candles} timeframe={historical?tf:timeframe}
     isDemo={historical?Boolean(data?.is_demo):isDemo} historySymbol={historical?data?.symbol:undefined}
     ready={!historical||Boolean(matching&&data.candles.length)}/>
 </>;
}
