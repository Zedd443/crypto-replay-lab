import React,{useState,useEffect,useRef} from 'react';
import {check} from './conditions.js';
import {TF_MILLISECONDS as width} from './ghostScenario.js';
import {INDICATORS} from './indicators.js';
import Ticket,{useBook} from './Ticket.jsx';
import {consume} from './paper.js';
import ChartPanel from './ChartPanel.jsx';
import {connect,history,intervals,keyOf} from './market.js';
import {calculateIndicator} from './indicators.js';

function useSaved(key,initial){
  const [state,set]=useState(()=>{try{return JSON.parse(localStorage.getItem(key))??initial}catch{return initial}});
  useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(state))}catch{}},[key,state]);
  return [state,set];
}
const fmt=x=>x?.toLocaleString('en-US',{maximumFractionDigits:7});
export default function Live(){
  const [symbol,pick]=useSaved('um-symbol','BTCUSDT');
  const [tf,setTf]=useSaved('um-tf','15m');
  const [watch,setWatch]=useSaved('um-list',['BTCUSDT','ETHUSDT','SOLUSDT']);
  const [results,setResults]=useState({});
  const [scanId,study]=useSaved('um-scanner','rsi');
  const [scanning,scan]=useState(false);
  const [rail,toggle]=useSaved('um-rail',true);
  const input=useRef();
  useEffect(()=>setResults({}),[tf,watch]);
  useEffect(()=>{
    const key=e=>{if(e.ctrlKey&&e.key==='k'){e.preventDefault();input.current.select()}};
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{
    const c=new AbortController();
    if(scanning)setResults({});
    if(scanning)(async()=>{
      for(const name of watch){
        try{
          const bars=(await history(name,tf,c.signal,99)).filter(b=>b.complete);
          const value=calculateIndicator(scanId,bars).series[0].points.findLast(p=>p.time===bars.at(-1)?.time/1000)?.value;
          if(!c.signal.aborted)setResults(r=>({...r,[name]:value?.toPrecision(5)??'—'}));
        }catch(err){
          if(c.signal.aborted)return;
          setResults(r=>({...r,[name]:'Offline'}));
          if(err.status===429||err.status===418)break;
        }
      }
      if(!c.signal.aborted)scan(false);
    })();
    return ()=>c.abort();
  },[watch,tf,scanning,scanId]);
  return <main className="workspace">
    <div className="toolbar">
      <form onSubmit={e=>{
        e.preventDefault();const name=input.current.value.trim().toUpperCase();
        if(!watch.includes(name))setWatch([name,...watch].slice(0,20));pick(name);
      }}>
        <input key={symbol} ref={input} defaultValue={symbol} required pattern="[a-zA-Z0-9]{2,20}[uU][sS][dD][tT]" aria-label="USDT symbol" title="Type a USDT symbol and press Enter (Ctrl+K)" size="12"/>
      </form>
      <div className="tf-list">{intervals.map(t=><button key={t} className={t===tf?'active':''} onClick={()=>setTf(t)}>{t}</button>)}</div>
      <button className="toolbar-right" onClick={()=>toggle(!rail)}>{rail?'Hide panel':'Watch & trade'}</button>
    </div>
    <Market key={keyOf(symbol,tf)} symbol={symbol} tf={tf} rail={rail}>
      <div className="rail-heading"><strong>Watchlist</strong><button disabled={scanning} onClick={()=>scan(true)}>{scanning?'Scanning…':'Scan'}</button></div>
      <select style={{width:'100%'}} aria-label="Scanner study" value={scanId} onChange={e=>study(e.target.value)}>
        {INDICATORS.filter(x=>x[2]!=='marker').map(([id,title])=><option key={id} value={id}>{title}</option>)}
      </select>
      {[...watch].sort((a,b)=>(+results[b]||0)-(+results[a]||0)).map(name=><div className="ticker" key={name}>
        <button className={symbol===name?'active':''} onClick={()=>pick(name)}>{name}</button>
        <span>{results[name]}</span><button aria-label={'Remove '+name} onClick={()=>setWatch(watch.filter(x=>x!==name))}>Remove</button></div>)}
    </Market>
  </main>;
}
function Market({symbol,tf,rail,children}){
  const key=keyOf(symbol,tf);
  const [{bars,status,error,lastUpdate},publish]=useState({bars:[],status:'Offline'});
  const [prior,keep]=useState([]),[loading,loadingOlder]=useState(false),[loadError,issue]=useState('');
  const previousPage=useRef(null);
  useEffect(()=>()=>previousPage.current?.abort(),[]);
  const visible=React.useMemo(()=>prior.length&&bars.length?[...prior.filter(b=>b.time<bars[0].time),...bars]:bars,[prior,bars]);
  async function older(){
    if(loading||!visible.length)return;
    loadingOlder(true);issue('');
    const controller=new AbortController();previousPage.current=controller;
    try{
       const page=await history(symbol,tf,controller.signal,499,visible[0].time-1);
       if(page.at(-1)?.time+width[tf]!==visible[0].time)throw Error('Missing bars before current window');
       if(!controller.signal.aborted)keep([...page,...prior].slice(-4800));
    }catch(e){if(!controller.signal.aborted)issue(e.message)}
    finally{if(!controller.signal.aborted)loadingOlder(false)}
  }
  const [drawings,save]=useSaved(key+':objects',[]);
  const [orders,trade]=useBook(key+':paper');
  const [rule,setRule]=useSaved(key+':alert',null);
  const [events,log]=useSaved(key+':events',[]);
  const [mode,tool]=useState(null),[selected,select]=useState(null);
  const [full,expand]=useState(false);
  const [level,edit]=useState(''),[direction,choose]=useState('above');
  const [higher,combine]=useState(''),[join,logic]=useState('AND');
  const line=drawings.find(d=>d.id===selected&&d.kind==='trendline');
  const noLevel=['EMA cross','trend break'].includes(direction);
  const stacks=useRef({past:[],future:[]});
  const change=next=>{stacks.current.past=[...stacks.current.past.slice(-39),drawings];stacks.current.future=[];save(next)};
  const alert=useRef(rule);alert.current=rule;
  useEffect(()=>{
    const undo=e=>{
      if(!e.ctrlKey||e.key.toLowerCase()!=='z'||e.target.closest('input,textarea,select'))return;
      const {past,future}=stacks.current;
      const [src,dst]=e.shiftKey?[future,past]:[past,future];
      if(src.length){e.preventDefault();dst.push(drawings);save(src.pop());select(null)}
    };
    document.addEventListener('keydown',undo);
    return ()=>document.removeEventListener('keydown',undo);
  },[drawings]);
  useEffect(()=>connect(symbol,tf,publish,(bar,previous,time,rows)=>{
    const r=alert.current;
    if(bar.complete&&r&&time>r.created&&bar.time>r.last&&
       time-(r.fired||0)>=(r.cooldown||0)*1000&&check(r,rows,tf)){
      const event=symbol+' '+tf+' closed '+r.direction+' '+r.level+' at '+bar.close;
      alert.current={...r,last:bar.time,fired:time};setRule(alert.current);
      log(old=>[new Date(time).toISOString()+' '+event,...old].slice(0,50));
      if(r.notify&&window.Notification?.permission==='granted')try{new Notification(event)}catch{}
    }
    trade(old=>consume(old,[{open:bar.close,high:bar.close,low:bar.close,time}]));
  }),[symbol,tf]);
  const last=bars.at(-1),price=last?.close,live=status==='Live';
  const fresh=()=>live&&Date.now()-lastUpdate<15000;
  const active=orders.at(-1)?.status==='open'?orders.at(-1):null;
  return <section className="panel chart-shell" data-fullscreen={full?'window':undefined}>
    <div className="quote" role="status"><strong>{symbol} · USDⓈ-M</strong>
      <span className={live?'ok':'warning'}>{status} {error}</span>
      {last&&<>O {fmt(last.open)} H {fmt(last.high)} L {fmt(last.low)} C {fmt(price)} V {fmt(last.volume)} · {last.complete?'Closed':'Forming'}</>}
      {live&&<span>{new Date(lastUpdate).toISOString().slice(11,19)} UTC</span>}
      {last&&<button disabled={loading||prior.length>=4800||!live} onClick={older}>{loading?'Loading…':'Earlier bars'}</button>}
      {loadError&&<span className="warning">{loadError}</span>}</div>
    <div className={'chart-with-aside live-grid'+(rail?'':' wide')}>
      {last?<ChartPanel candles={visible} sessionId={key} timeframe={tf} drawings={drawings} drawingMode={mode}
        onDrawingMode={tool} selectedDrawing={selected} onSelectDrawing={select}
        onNewLine={d=>{const id=crypto.randomUUID();change([...drawings,{...d,id,timeframe:tf}]);select(id)}}
        onUpdateDrawing={(id,patch)=>change(drawings.map(d=>d.id===id?{...d,...patch}:d))}
        onRemoveDrawing={id=>{change(id?drawings.filter(d=>d.id!==id):[]);select(null)}}
        fullscreen={full} onToggleFullscreen={()=>expand(!full)} orders={orders} paperPosition={active}
        positionLocked={!live&&!!active} onAdjustPosition={(id,k,v)=>{
          if(fresh()&&['take_profit','stop_loss'].includes(k)&&v>0&&(v-price)*(active.side==='long'?1:-1)*(k==='stop_loss'?-1:1)>0)
            trade([...orders.slice(0,-1),{...active,[k]:v}]);
        }}/>:
        <div className="waiting">{status==='Offline'?'No cached candles. Try another symbol or open Replay.':'Loading Binance history…'}</div>}
      {rail&&<aside className="trade-rail market">{children}
        <h3>Close alert</h3>
        {rule?<button onClick={()=>setRule(null)}>Remove · {rule.direction} {rule.level} {rule.higher&&rule.join+' '+rule.higher+' RSI > 50'}</button>:<form onSubmit={async e=>{
          e.preventDefault();const notify=e.target.elements.desktop.checked,cooldown=+e.target.elements.cooldown.value;
          if(notify&&window.Notification)await Notification.requestPermission().catch(()=>{});
          setRule({direction,level:noLevel?'':+level,created:Date.now(),last:0,notify,cooldown,higher,join,line});
        }}><select value={direction} onChange={e=>choose(e.target.value)}>{['above','below','cross above','cross below','volume above','ATR above','RSI above','EMA cross','trend break'].map(x=><option key={x}>{x}</option>)}</select>
          {!noLevel&&<input aria-label="Alert level" required type="number" step="any" min="0" value={level} placeholder="Price" onChange={e=>edit(e.target.value)}/>}
          {direction==='trend break'&&<p>{line?'Selected trendline snapshot':'Select a trendline on the chart.'}</p>}
          <label>Cooldown s <input name="cooldown" type="number" min="0" defaultValue="0"/></label>
          <select value={higher} aria-label="Higher interval confirmation" onChange={e=>combine(e.target.value)}>
            <option value="">No second condition</option>{intervals.filter(t=>width[t]>width[tf]&&width[t]%width[tf]===0&&width[t]/width[tf]<=30).map(t=>
              <option key={t} value={t}>{t} RSI above 50</option>)}
          </select>
          {higher&&<select aria-label="Rule logic" value={join} onChange={e=>logic(e.target.value)}><option>AND</option><option>OR</option></select>}
          <label><input name="desktop" type="checkbox"/> Desktop</label> <button disabled={noLevel?direction==='trend break'&&!line:!(+level>0)}>Set alert</button></form>}
        <p>Alerts and paper fills run only on this active live chart.</p>
        {events.map(x=><p key={x}>{x}</p>)}
        <Ticket orders={orders} trade={trade} price={price} tf={tf} ready={live} fresh={fresh}/>
      </aside>}
    </div>
  </section>;
}
