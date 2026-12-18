import MetricGuide from './MetricGuide.jsx';
import React,{useState,useEffect} from 'react';
import {makeOrder,exit,consume} from './paper.js';
import {evaluateTrades} from './research.js';

const fmt=x=>Number.isFinite(x)?x.toLocaleString('en-US',{maximumFractionDigits:6}):'—';
const fields={quantity:'Quantity',sl:'Stop %',tp:'Target %',feePct:'Fee % per side',slipPct:'Slippage % per fill',trail:'Trail % · 0 off',risk:'Risk USDT · 0 off'};
const defaults={type:'market',quantity:0.01,sl:1,tp:2,feePct:.05,slipPct:0,trail:0,risk:0,trigger:0,split:false};
export function useBook(key){
 const [book,save]=useState(()=>({key,orders:JSON.parse(localStorage.getItem(key)||'[]')}));
 const orders=key===book.key?book.orders:[];
 useEffect(()=>{
   if(key!==book.key)save({key,orders:JSON.parse(localStorage.getItem(key)||'[]')});
   else if(orders.length||localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(orders));
 },[key,book]);
 function trade(next){
   save(old=>{
     if(old.key!==key)return old;
     const value=typeof next==='function'?next(old.orders):next;
     return value===old.orders?old:{key,orders:value};
   });
 }
 return [orders,trade];
}
export function ReplayTicket({session,tf,price,busy}){
 const key='advanced:'+session.id;
 const [orders,trade]=useBook(key);
 const [error,report]=useState('');
 const current=orders.at(-1);
 const start=current&&current.status!=='closed'?current.last:null;
 const behind=start!=null&&start<session.clock_ms;
 useEffect(()=>{
   if(!behind)return;
   let active=true;
   const c=new AbortController();
   fetch('/api/sessions/'+session.id+'/observations?after='+start+'&until='+session.clock_ms,{signal:c.signal})
     .then(async res=>{
       if(!res.ok)throw Error('Failed to load visible execution bars');
       const bars=await res.json();
       if(!active)return;
       if(!bars.length)throw Error('Execution history missing');
       trade(old=>{
          const out=consume(old,bars);
          if(out.at(-1).status!=='closed')out[out.length-1]={...out.at(-1),last:bars.at(-1).time};
          return out;
       });
     }).catch(e=>{if(active)report(e.message)});
   return ()=>{active=false;c.abort()};
 },[session.id,start,session.clock_ms,behind]);
 return <details className="market"><summary>Advanced paper orders</summary>
   <p>Separate local journal · visible base bars only</p>
   {error&&<p role="alert">{error}</p>}
   <Ticket orders={orders} trade={trade} price={price} tf={tf} time={session.clock_ms} ready={!busy&&!behind&&!error} fresh={()=>!busy&&!behind&&!error}/>
 </details>;
}
export default function Ticket({orders,trade,price,tf,time,ready,fresh}){
 const [config,edit]=useState(defaults),[error,report]=useState('');
 const set=(key,value)=>edit({...config,[key]:value});
 const p=orders.at(-1),active=p&&p.status!=='closed';
 const entry=config.type==='market'?price:+config.trigger;
 const spec=Object.fromEntries(Object.entries(config).map(([k,v])=>[k,typeof defaults[k]==='number'?Number(v):v]));
 if(spec.risk>0)spec.quantity=spec.risk/(entry*spec.sl/100);
 const {feePct,slipPct,...order}=spec;
 const costsValid=config.feePct!==''&&config.slipPct!==''&&feePct>=0&&feePct<=10&&slipPct>=0&&slipPct<=10;
 const valid=costsValid&&ready&&entry>0&&spec.quantity>0&&Number.isFinite(spec.quantity)&&spec.sl>0&&spec.tp>0&&spec.risk>=0;
 const now=()=>time??Date.now();
 function change(callback){
   if(!fresh())return;
   try{report('');trade(callback())}catch(e){report(e.message)}
 }
 const place=side=>change(()=>[...orders,makeOrder({...order,bps:feePct*100,slip:slipPct*100,side,tf},price,now())]);
 const close=f=>change(()=>[...orders.slice(0,-1),...exit(p,price,now(),'manual',f)]);
 const closed=orders.filter(o=>o.status==='closed');
 const stats=evaluateTrades(closed);
 function download(){
   const columns=['id','side','tf','type','quantity','entry_ms','entry_price','exit_ms','exit_price','exit_reason','gross','fees','pnl','r','mfe','mae','ambiguous','ambiguousEntry'];
   const data=[columns.join(','),...closed.map(o=>columns.map(k=>o[k]).join(','))];
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data.join('\n')]));a.download='paper-trades.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }
 return <>
   <h3>Paper · {tf}</h3>
   {error&&<p role="alert">{error}</p>}
   {active?p.status==='pending'?<>
      <p>{p.side} {p.type} @ {fmt(p.trigger)}</p>
      <button disabled={!ready} onClick={()=>change(()=>orders.slice(0,-1))}>Cancel order</button></>:<>
      <p>{p.side} {p.quantity} @ {fmt(p.entry_price)} · SL {fmt(p.stop_loss)} · TP {fmt(p.take_profit)}</p>
      <button disabled={!ready} onClick={()=>close(1)}>Close position</button>
      <button disabled={!ready} onClick={()=>close(.5)}>Close half</button>
      <button disabled={!ready||(price-p.entry_price)*(p.side==='long'?1:-1)<=0} onClick={()=>change(()=>[...orders.slice(0,-1),{...p,stop_loss:p.entry_price,last:now()}])}>Stop to entry</button>
   </>:<>
    <div className="ticket">
      <label>Order<select value={config.type} onChange={e=>set('type',e.target.value)}>{['market','limit','stop'].map(v=><option key={v}>{v}</option>)}</select></label>
      {Object.entries({...fields,...(config.type!=='market'?{trigger:'Trigger'}:{})}).map(([k,title])=>
        <label key={k}>{title}<input type="number" min="0" step="any" disabled={k==='quantity'&&spec.risk>0}
          value={k==='quantity'&&spec.risk>0?(Number.isFinite(spec.quantity)?spec.quantity:''):config[k]} onChange={e=>set(k,e.target.value)}/></label>)}
    </div>
    <label><input type="checkbox" checked={config.split} onChange={e=>set('split',e.target.checked)}/> Half at midpoint target</label>
    {costsValid?<p>Fee on entry and exit · {fmt(feePct*2)}% total at unchanged price.</p>:<p role="alert">Enter costs from 0% to 10%.</p>}
    <p>Observed price · {valid?'Risk '+fmt(entry*spec.quantity*spec.sl/100)+' USDT · '+fmt(spec.tp/spec.sl)+' R before costs':'Waiting for data and valid inputs'}</p>
    <button disabled={!valid} className="accent" onClick={()=>place('long')}>Long</button> <button disabled={!valid} onClick={()=>place('short')}>Short</button>
   </>}
   {closed.length>0&&<>
     <p>{stats.count} exits · Net {fmt(stats.grossPnl)} USDT · Win rate {fmt(stats.winRate)}% · Profit factor {fmt(stats.profitFactor)} · Max drawdown {fmt(stats.maxDrawdown)} USDT · Average {fmt(stats.expectancy)} USDT per exit</p>
     <MetricGuide unit="USDT"/>
     <button onClick={download}>Export trades</button>
     {closed.reverse().map(o=><p key={o.id}>{o.side} · {o.exit_reason} {o.ambiguous?'(ambiguous)':''} · gross {fmt(o.gross)} · fees {fmt(o.fees)} · net {fmt(o.pnl)} · {fmt(o.r)} R · {fmt((o.exit_ms-o.entry_ms)/1000)} s</p>)}
   </>}
 </>;
}
