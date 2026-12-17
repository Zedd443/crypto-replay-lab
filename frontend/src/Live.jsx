import React,{useState,useEffect,useRef} from 'react';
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
          const bars=(await history(name,tf,c.signal,50)).filter(b=>b.complete);
          const value=calculateIndicator('rsi',bars).series[0].points.at(-1)?.value;
          if(!c.signal.aborted)setResults(r=>({...r,[name]:value?.toFixed(1)??'—'}));
        }catch(err){
          if(c.signal.aborted)return;
          setResults(r=>({...r,[name]:'Offline'}));
          if(err.status===429||err.status===418)break;
        }
      }
      if(!c.signal.aborted)scan(false);
    })();
    return ()=>c.abort();
  },[watch,tf,scanning]);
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
      <div className="rail-heading"><strong>Watchlist</strong><button disabled={scanning} onClick={()=>scan(true)}>{scanning?'Scanning…':'Scan RSI 14'}</button></div>
      {[...watch].sort((a,b)=>(+results[b]||0)-(+results[a]||0)).map(name=><div className="ticker" key={name}>
        <button className={symbol===name?'active':''} onClick={()=>pick(name)}>{name}</button>
        <span>{results[name]}</span><button aria-label={'Remove '+name} onClick={()=>setWatch(watch.filter(x=>x!==name))}>Remove</button></div>)}
    </Market>
  </main>;
}
function settle(p,price,time,reason){
  const gross=(price-p.entry_price)*p.quantity*(p.side==='long'?1:-1);
  const fees=(price+p.entry_price)*p.quantity*p.bps/10000;
  return {...p,status:'closed',exit_ms:time,exit_price:price,exit_reason:reason,gross,fees,pnl:gross-fees};
}
function Market({symbol,tf,rail,children}){
  const key=keyOf(symbol,tf);
  const [{bars,status,error,lastUpdate},publish]=useState({bars:[],status:'Offline'});
  const [drawings,save]=useSaved(key+':objects',[]);
  const [orders,trade]=useSaved(key+':paper',[]);
  const [rule,setRule]=useSaved(key+':alert',null);
  const [events,log]=useSaved(key+':events',[]);
  const [mode,tool]=useState(null),[selected,select]=useState(null);
  const [full,expand]=useState(false);
  const [quantity,qty]=useState('0.01'),[sl,stop]=useState('1'),[tp,take]=useState('2'),[fee,bps]=useState('5');
  const [level,edit]=useState(''),[direction,choose]=useState('above');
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
  useEffect(()=>connect(symbol,tf,publish,(bar,previous,time)=>{
    const r=alert.current;
    if(bar.complete&&r&&time>r.created&&bar.time>r.last&&
       (r.direction==='above'?bar.close>r.level:bar.close<r.level)){
      const event=symbol+' '+tf+' closed '+r.direction+' '+r.level+' at '+bar.close;
      alert.current={...r,last:bar.time};setRule(alert.current);
      log(old=>[new Date(time).toISOString()+' '+event,...old].slice(0,50));
      if(r.notify&&window.Notification?.permission==='granted')try{new Notification(event)}catch{}
    }
    trade(old=>{
      const p=old.at(-1);
      if(p?.status!=='open'||p.entry_ms>=time)return old;
      const sign=p.side==='long'?1:-1;
      const reason=sign*(bar.close-p.stop_loss)<=0?'sl':sign*(bar.close-p.take_profit)>=0?'tp':null;
      return reason?[...old.slice(0,-1),settle(p,bar.close,time,reason)]:old;
    });
  }),[symbol,tf]);
  const last=bars.at(-1),price=last?.close,live=status==='Live';
  const fresh=()=>live&&Date.now()-lastUpdate<15000;
  const active=orders.at(-1)?.status==='open'?orders.at(-1):null;
  const valid=live&&+quantity>0&&+sl>0&&+tp>0&&+sl<100&&+tp<100&&fee!==''&&+fee>=0&&+fee<10000&&Number.isFinite(price*quantity);
  function place(side){
    if(!valid||!fresh()||active)return;
    const sign=side==='long'?1:-1;
    trade([...orders,{id:crypto.randomUUID(),mode:'bracket',side,status:'open',quantity:+quantity,bps:+fee,
      entry_price:price,entry_ms:Date.now(),stop_loss:price*(1-sign*sl/100),take_profit:price*(1+sign*tp/100)}]);
  }
  return <section className="panel chart-shell" data-fullscreen={full?'window':undefined}>
    <div className="quote" role="status"><strong>{symbol} · USDⓈ-M</strong>
      <span className={live?'ok':'warning'}>{status} {error}</span>
      {last&&<>O {fmt(last.open)} H {fmt(last.high)} L {fmt(last.low)} C {fmt(price)} V {fmt(last.volume)} · {last.complete?'Closed':'Forming'}</>}
      {live&&<span>{new Date(lastUpdate).toISOString().slice(11,19)} UTC</span>}</div>
    <div className={'chart-with-aside live-grid'+(rail?'':' wide')}>
      {last?<ChartPanel candles={bars} sessionId={key} timeframe={tf} drawings={drawings} drawingMode={mode}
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
        {rule?<button onClick={()=>setRule(null)}>Remove · {rule.direction} {rule.level}</button>:<form onSubmit={async e=>{
          e.preventDefault();const notify=e.target.elements.desktop.checked;
          if(notify&&window.Notification)await Notification.requestPermission().catch(()=>{});
          setRule({direction,level:+level,created:Date.now(),last:0,notify});
        }}><select value={direction} onChange={e=>choose(e.target.value)}><option>above</option><option>below</option></select>
          <input aria-label="Alert level" required type="number" step="any" min="0" value={level} placeholder="Price" onChange={e=>edit(e.target.value)}/>
          <label><input name="desktop" type="checkbox"/> Desktop</label> <button disabled={!(+level>0)}>Set alert</button></form>}
        <p>Alerts and paper fills run only on this active live chart.</p>
        {events.map(x=><p key={x}>{x}</p>)}
        <h3>Paper · {tf}</h3>
        {active?<><p>{active.side} {active.quantity} @ {fmt(active.entry_price)}</p>
          <button disabled={!live} onClick={()=>fresh()&&trade([...orders.slice(0,-1),settle(active,price,Date.now(),'manual')])}>Close position</button></>:
          <><div className="ticket">{[['Quantity',quantity,qty],['Stop %',sl,stop],['Target %',tp,take],['Fee bps / side',fee,bps]].map(([label,value,set])=>
            <label key={label}>{label}<input type="number" step="any" value={value} onChange={e=>set(e.target.value)}/></label>)}</div>
          <p>Observed price · {valid?'Risk '+fmt(price*quantity*sl/100)+' USDT · '+fmt(tp/sl)+' R before fees':'Waiting for valid inputs and live price'}</p>
          <button disabled={!valid} className="accent" onClick={()=>place('long')}>Long</button> <button disabled={!valid} onClick={()=>place('short')}>Short</button></>}
        {orders.filter(p=>p.status==='closed').reverse().map(p=><p key={p.id}>{p.side} · {p.exit_reason} · gross {fmt(p.gross)} · fees {fmt(p.fees)} · net {fmt(p.pnl)}</p>)}
      </aside>}
    </div>
  </section>;
}
