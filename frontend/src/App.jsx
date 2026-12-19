import {Activity,History,FlaskConical,Database,Settings2,ChartCandlestick} from 'lucide-react';
const navIcons={live:Activity,replay:History,research:FlaskConical,data:Database,settings:Settings2};
import React, { useEffect, useRef, useState } from 'react';
import ChartPanel from './ChartPanel.jsx';
import {ReplayTicket} from './Ticket.jsx';
import OrderPanel from './OrderPanel.jsx';
import ResearchPanel from './ResearchPanel.jsx';

import DataTools from './DataTools.jsx';
import Settings,{preferences} from './Settings.jsx';
import Live from './Live.jsx';
import {TF_MILLISECONDS} from './ghostScenario.js';
const TFS=Object.keys(TF_MILLISECONDS).sort((a,b)=>TF_MILLISECONDS[a]-TF_MILLISECONDS[b]);
const baseTf=(ms)=>ms===900000?'15m':'1m';

async function api(path,options) {
  const response=await fetch(path,options);
  const data=await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const post=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

export default function App(){
  const [settings,apply]=useState(preferences);
  const [page,route]=useState(location.hash);
  useEffect(()=>{
    const change=()=>route(location.hash);
    window.addEventListener('hashchange',change);
    return ()=>window.removeEventListener('hashchange',change);
  },[]);
  const mode=['live','replay','data','research','settings'].includes(page.slice(2))?page.slice(2):'replay';
  return <div className={'app'+(settings.light?' light':'')} style={{zoom:settings.scale/100,'--rail':settings.rail+'px'}}>
    <header className="topbar"><strong className="brand"><ChartCandlestick/>Replay Lab</strong>
      <nav>{['live','replay','research','data','settings'].map(x=><a key={x} aria-label={x} title={x} href={'#/'+x} aria-current={mode===x?'page':undefined}>{React.createElement(navIcons[x])}<span>{x}</span></a>)}</nav>
    </header>
    {mode==='settings'?<Settings settings={settings} onChange={next=>{apply(next);localStorage.setItem('crl-settings',JSON.stringify(next))}}/>:mode==='live'?<Live/>:<Replay mode={mode}/>}
  </div>;
}
function Replay({mode}) {
  const [strict,setStrict]=useState(true);
  const [clock,setClock]=useState('');
  const [playing,play]=useState(false),[speed,rate]=useState(1);
  const [datasets,setDatasets]=useState([]);
  const [selected,setSelected]=useState('synthetic-demo');
  const [session,setSession]=useState(null);
  const [candles,setCandles]=useState([]);
  const [tf,setTf]=useState(()=>localStorage.getItem('crl-tf:'+localStorage.getItem('crl-session'))||'1h');
  const [drawings,setDrawings]=useState([]);
  const [selectedDrawing,setSelectedDrawing]=useState(null);
  const activePlan=drawings.find(d=>d.id===selectedDrawing&&['long_position','short_position'].includes(d.kind));
  const [orders,setOrders]=useState([]);
  const [showOrders,setShowOrders]=useState(false);
  useEffect(()=>{if(activePlan)setShowOrders(true)},[activePlan?.id]);
  const [selectedPosition,setSelectedPosition]=useState(null);
  const [tradeShortcut,setTradeShortcut]=useState(null);
  const openTradeShortcut=side=>{setShowOrders(true);setTradeShortcut({side});};
  const openBrackets=orders.filter(order=>order.mode==='bracket' && order.status==='open');
  const activePosition=orders.find(order=>order.mode==='bracket'&&order.id===selectedPosition)||openBrackets.at(-1);
  const chartShell=useRef(null);
  const [fullscreen,setFullscreen]=useState(null);

  useEffect(()=>{
    const sync=()=>setFullscreen(mode=>document.fullscreenElement===chartShell.current?'browser':
      mode==='browser'?null:mode);
    const escape=event=>{
      if(event.key==='Escape')setFullscreen(mode=>mode==='window'?null:mode);
    };
    document.addEventListener('fullscreenchange',sync);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('fullscreenchange',sync);
      document.removeEventListener('keydown',escape);
    };
  },[]);

  const toggleFullscreen=async()=>{
    if(fullscreen==='browser'){
      await document.exitFullscreen();
    }else if(fullscreen==='window'){
      setFullscreen(null);
    }else{
      try{
        await chartShell.current.requestFullscreen();
      }catch{
        setFullscreen('window');
      }
    }
  };
  const [drawingMode,setDrawingMode]=useState(null);
  const [syncStatus,setSyncStatus]=useState('');
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [symbol,setSymbol]=useState('BTCUSDT');
  const [upload,setUpload]=useState(null);
  const [review,showReview]=useState(false);
  const showData=mode==="data";
  const [blind,setBlind]=useState(false);

  const refreshDatasets=async()=>{
    const data=await api('/api/datasets');
    setDatasets(data);
    return data;
  };

  const refreshSession=async(sid,timeframe=tf)=>{
    const path='/api/sessions/'+sid;
    const state=await api(path);
    const [candleData,drawData,orderData]=await Promise.all([
      api(path+'/candles?tf='+timeframe),
      api(path+'/drawings'),
      api(path+'/orders?cursor='+state.cursor),
    ]);
    if(candleData.clock_ms!==state.clock_ms)throw new Error('Replay cursor changed while loading candles.');
    setSession(state);setCandles(candleData.candles);setDrawings(drawData);setOrders(orderData);
    return state;
  };

  useEffect(()=>{
    let active=true;
    (async()=>{
      try {
        const data=await api('/api/datasets');
        if(!active) return;
        setDatasets(data);
        const saved=localStorage.getItem('crl-session');
        if(saved){
          try {
            const state=await api(`/api/sessions/${saved}`);
            if(active){
              setSession(state);setSelected(state.dataset_id);
              const candlesPayload=await api(`/api/sessions/${saved}/candles?tf=${tf}`);
              const drawingsPayload=await api(`/api/sessions/${saved}/drawings`);
              const orderPayload=await api(`/api/sessions/${saved}/orders?cursor=${state.cursor}`);
              if(active){
                setCandles(candlesPayload.candles);setDrawings(drawingsPayload);setOrders(orderPayload);
              }
            }
            return;
          }catch { localStorage.removeItem('crl-session'); }
        }
        const initial=data.find(d=>d.symbol==='BTCUSDT'&&d.base_ms===900000&&d.source_label?.startsWith('Monthly Parquet'))||data.find(d=>d.id==='raw:BTCUSDT')||data.find(d=>d.id==='synthetic-demo')||data[0];
        if(initial && active){
          const created=await post('/api/sessions',{dataset_id:initial.id,start:'random',strict:!initial.is_demo});
          if(!active)return;
          localStorage.setItem('crl-session',created.id);localStorage.setItem('start:'+created.id,created.clock_ms);
          setSelected(initial.id);setSession(created);
          const payload=await api(`/api/sessions/${created.id}/candles?tf=1h`);
          setCandles(payload.candles);
        }
      }catch(e){if(active)setError(e.message);}finally{if(active)setBusy(false);}
    })();
    return()=>{active=false;};
  },[]);

  const run=async(fn)=>{
    if(busy)return;
    setBusy(true);setError('');
    try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}
  };

  const openReplay=async(datasetId,start)=>{
    const origin=location.hash;
    play(false);
    const created=await post('/api/sessions',{dataset_id:datasetId,start,strict,
      ...(typeof start==='number'?{clock_ms:start}:start==='timestamp'?{clock_ms:Date.parse(clock+'Z')}:{})});
    await refreshSession(created.id,'1h');
    localStorage.setItem('crl-session',created.id);localStorage.setItem('start:'+created.id,created.clock_ms);
    if(location.hash===origin)location.hash='/replay';
    setSelected(datasetId);setTf('1h');setDrawingMode(null);setSelectedDrawing(null);
  };

  const resume=id=>run(async()=>{
    const origin=location.hash;
    play(false);
    const interval=localStorage.getItem('crl-tf:'+id)||'1h';
    const state=await refreshSession(id,interval);
    localStorage.setItem('crl-session',id);
    setSelected(state.dataset_id);setTf(interval);setDrawingMode(null);setSelectedDrawing(null);
    if(location.hash===origin)location.hash='/replay';
  });

  const newSession=(datasetId=selected,start='random')=>run(async()=>{
    setSyncStatus('');
    await openReplay(datasetId,start);
  });

  const syncLatest=()=>run(async()=>{
    if(!session)return;
    setSyncStatus('');
    const result=await post('/api/datasets/'+encodeURIComponent(session.dataset_id)+'/sync',{});
    await openReplay(session.dataset_id,'latest');
    const last=new Date(result.last_ms+900000).toISOString().slice(0,16).replace('T',' ');
    setSyncStatus(last+' UTC'+(result.added?' / +'+result.added+' candles':''));
  });

  const step=(amount)=>run(async()=>{
    if(!session)return;
    await post(`/api/sessions/${session.id}/step`,{amount,timeframe:tf});
    await refreshSession(session.id,tf);
  });

  const changeTf=(value)=>run(async()=>{
    if(!session)return;
    await refreshSession(session.id,value);
    setTf(value);localStorage.setItem('crl-tf:'+session.id,value);
  });

  const addLine=(drawing)=>run(async()=>{
    if(!session)return;
    const created=await post('/api/sessions/'+session.id+'/drawings',{...drawing,timeframe:tf});
    setDrawings(await api('/api/sessions/'+session.id+'/drawings'));
    setSelectedDrawing(created.id);
  });

  const updateDrawing=(id,changes)=>run(async()=>{
    if(!session)return;
    const url='/api/sessions/'+session.id+'/drawings/'+encodeURIComponent(id);
    await api(url,{method:'PATCH',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(changes)});
    setDrawings(await api('/api/sessions/'+session.id+'/drawings'));
  });

  const removeDrawing=(id)=>run(async()=>{
    if(!session)return;
    const path='/api/sessions/'+session.id+'/drawings';
    await api(id?path+'/'+encodeURIComponent(id):path,{method:'DELETE'});
    setDrawings(await api(path));
    if(id)setSelectedDrawing(current=>current===id?null:current);
    else setSelectedDrawing(null);
  });

  const placeFromDrawing=(drawingId,quantity)=>run(async()=>{
    if(!session)return;
    const drawing=drawings.find(d=>d.id===drawingId);
    if(!drawing)return;
    const side=drawing.kind==='long_position'?'long':'short';
    const path='/api/sessions/'+session.id+'/orders';
    const placed=await post(path,{mode:'bracket',side,quantity,
      drawing_id:drawingId,cursor:session.cursor});
    setSelectedPosition(placed.id);
    setOrders(await api(path+'?cursor='+session.cursor));
  });

  const placeOrder=(side,quantity,tpPercent,slPercent)=>run(async()=>{
    const path='/api/sessions/'+session.id+'/orders';
    const placed=await post(path,{side,quantity,cursor:session.cursor,
      mode:'bracket',tp_percent:tpPercent,sl_percent:slPercent});
    setSelectedPosition(placed.id);
    setOrders(await api(path+'?cursor='+session.cursor));
  });

  const manageOrder=(id,action)=>run(async()=>{
    const path='/api/sessions/'+session.id+'/orders';
    if(action==='cancel'){
      await api(path+'/'+id,{method:'DELETE'});
    }else if(action==='close-now'){
      await post('/api/sessions/'+session.id+'/paper-positions/'+id+'/close',{cursor:session.cursor});
    }else{
      await post(path+'/'+id+'/close',{cursor:session.cursor});
    }
    setOrders(await api(path+'?cursor='+session.cursor));
  });

  const adjustPosition=(id,key,value)=>run(async()=>{
    const path='/api/sessions/'+session.id;
    await api(path+'/paper-positions/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({cursor:session.cursor,[key]:value})});
    setOrders(await api(path+'/orders?cursor='+session.cursor));
  });

  const importFile=()=>run(async()=>{
    if(!upload)throw new Error('Choose a 1m Binance CSV/ZIP first');
    const form=new FormData();
    form.append('file',upload);
    form.append('symbol',symbol);
    const response=await fetch('/api/datasets/import',{method:'POST',body:form});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Import failed');
    await refreshDatasets();
    setSelected(result.id);
    setUpload(null);
  });

  const date=session ? new Date(session.clock_ms).toISOString().replace('T',' ').slice(0,16)+' UTC':'—';

  useEffect(()=>{
    if(!playing||busy)return;
    if(!session||session.cursor>=session.total-1||error||mode!=='replay'){play(false);return}
    const timer=setTimeout(()=>step(1),1000/speed);
    return ()=>clearTimeout(timer);
  },[playing,busy,speed,session,error,mode]);
  useEffect(()=>{
    function key(e){
      if(e.target.closest('input,select,button,textarea,[contenteditable]')||e.ctrlKey||e.altKey||e.metaKey||mode!=='replay')return;
      if(e.code==='Space'){e.preventDefault();play(v=>!v)}
      if(!busy&&session&&(e.key==='ArrowRight'||(e.key==='ArrowLeft'&&!session.strict))){
        e.preventDefault();play(false);step((e.shiftKey?10:1)*(e.key==='ArrowRight'?1:-1));
      }
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  return <div>
    <main className="workspace">
      <section className="headline">
        <strong>{mode==='research'?'Research Lab · Replay session: '+(blind?'Hidden asset':datasets.find(d=>d.id===session?.dataset_id)?.symbol||'Loading'):session?.strict?'Strict replay':'Exploratory replay'} · {blind?'Hidden':date}</strong>
        <div className="headline-actions">
          {mode==='research'&&session&&<label>Replay timeframe <select value={tf} disabled={busy} onChange={e=>changeTf(e.target.value)}>
            {TFS.filter(t=>TF_MILLISECONDS[t]%session.base_ms===0).map(t=><option key={t}>{t}</option>)}
          </select></label>}
          <label><input type="checkbox" checked={strict} onChange={e=>setStrict(e.target.checked)}/> Strict next run</label>
          <button onClick={()=>location.hash=showData?'/replay':'/data'}>{showData?'Back':'Data / import'}</button>
          <button className="accent" disabled={busy} onClick={()=>newSession()}>New replay</button>
        </div>
      </section>
      {error&&<div className="alert" role="alert">{error}</div>}
      {showData&&<section className="panel data-panel">
        <strong>Import historical Binance USDT-M 1-minute klines</strong>
        <p>Local futures OHLCV Parquet: data/futures (1m), data/resampled (15m) or data/index (15m OHLCV only). Index-price files without volume are not tradable candles. CSV/ZIP imports use 1m data (max 30MB); gaps are flagged.</p>
        <div className="data-actions">
          <label>Dataset<select value={selected} onChange={e=>setSelected(e.target.value)}>{datasets.map(d=><option key={d.id} value={d.id}>{d.symbol} · {baseTf(d.base_ms)}{d.source_label?' · '+d.source_label:''}{d.candles!=null?' ('+d.candles.toLocaleString()+' bars)':''}{d.is_demo?' — SYNTHETIC':''}{d.gap_count?' — GAPS':''}</option>)}</select></label>
          <label>Start at UTC close<input type="datetime-local" value={clock} onChange={e=>setClock(e.target.value)}/></label>
          <button disabled={busy||!clock} onClick={()=>newSession(selected,'timestamp')}>Start here</button>
          <label>Symbol<input value={symbol} onChange={e=>setSymbol(e.target.value)}/></label>
          <label>File<input type="file" accept=".csv,.zip" onChange={e=>setUpload(e.target.files?.[0]||null)}/></label>
          <button disabled={busy} onClick={importFile}>Import</button>
        </div>
        <p>After selecting a dataset, press <strong>New replay</strong> to start a new session.</p>
        <DataTools symbol={symbol} resume={resume} create={newSession} session={session} busy={busy}
          refresh={async id=>{await refreshDatasets();setSelected(id)}}/>
      </section>}
      {mode==='research'&&session&&<ResearchPanel datasets={datasets} onRefreshDatasets={refreshDatasets} blind={blind} orders={orders} drawings={drawings} candles={candles} session={session}
        timeframe={tf} isDemo={Boolean(datasets.find(d=>d.id===session.dataset_id)?.is_demo)}
        selectedDrawing={selectedDrawing} onSelectDrawing={setSelectedDrawing}/>}
      {mode==='replay'&&<section ref={chartShell} className="panel chart-shell" data-fullscreen={fullscreen||undefined}>
        <div className="toolbar">
          <div className="instrument">
            {blind?<span>ASSET X</span>:<select aria-label="Symbol" disabled={busy} value={session?.dataset_id||''}
              onChange={e=>newSession(e.target.value)}>
              {!session&&<option value="">Loading...</option>}
              {[...datasets].sort((a,b)=>a.symbol.localeCompare(b.symbol)).map(d=>
                <option key={d.id} value={d.id}>{d.symbol} / {baseTf(d.base_ms)}{d.source_label?' · '+d.source_label:''}</option>)}
            </select>}
          </div>
          <div className="tf-list">{TFS.map(t=><button className={tf===t?'active':''} key={t} disabled={busy||!session||TF_MILLISECONDS[t]%session.base_ms!==0} onClick={()=>changeTf(t)}>{t.toUpperCase()}</button>)}</div>
          <div className="toolbar-right">
            <button aria-expanded={showOrders} disabled={!session} onClick={()=>setShowOrders(open=>!open)}>
              Trade{orders.length>0?' ('+orders.length+')':''}
            </button>
            <button disabled={busy||!session} onClick={()=>newSession(session.dataset_id,'latest')}>Latest local</button>
            {session?.dataset_id.startsWith('raw:')&&<button disabled={busy} onClick={syncLatest}>Sync Binance</button>}
            {syncStatus&&<span className="muted" role="status">{syncStatus}</span>}
          </div>
        </div>
        <div className={'chart-with-aside'+(showOrders?'':' hidden-ticket')}>
          <ChartPanel strict={session?.strict} candles={candles} timeframe={tf} sessionId={session?.id}
            drawings={drawings} drawingMode={drawingMode} onNewLine={addLine} onUpdateDrawing={updateDrawing} busy={busy}
            selectedDrawing={selectedDrawing} onSelectDrawing={setSelectedDrawing} orders={orders}
            onDrawingMode={setDrawingMode} onRemoveDrawing={removeDrawing}
            fullscreen={Boolean(fullscreen)} onToggleFullscreen={toggleFullscreen}
            paperPosition={activePosition} onAdjustPosition={adjustPosition}
            positionLocked={busy||session?.cursor!==session?.max_seen_cursor}
            onTradeShortcut={openTradeShortcut}/>
          {showOrders&&<aside className="trade-rail" aria-label="Paper trade controls">
            <div className="rail-heading"><strong>TRADE CONTROL</strong><span>PAPER ONLY</span></div>
            {showOrders&&session?<OrderPanel orders={orders} busy={busy} session={session}
              onPlace={placeOrder} onManage={manageOrder} activePosition={activePosition?.id}
              onSelect={setSelectedPosition} shortcut={tradeShortcut}
              drawing={activePlan} onUpdateDrawing={updateDrawing} onExecuteDrawing={placeFromDrawing}
              markPrice={candles.at(-1)?.close}/>:
              <button onClick={()=>setShowOrders(true)}>Show trade controls</button>}
            {session?.strict&&<ReplayTicket key={session.id} session={session} price={candles.at(-1)?.close} busy={busy} tf={tf}/>}
          </aside>}
          <aside className="sideinfo">
            <div className="small-label">REPLAY CLOCK</div>
            <div className="clock">{blind?'DATE HIDDEN':date}</div>
            <div className="small-label">SESSION</div>
            <div className="mono">{session?.id?.slice(0,8)||'—'}</div>
            <div className="small-label">PROGRESS</div>
            <div className="mono">{session?.cursor?.toLocaleString()||0} / {session?.total?.toLocaleString()||0}</div>
            <div className="small-label">DRAWINGS SAVED</div>
            <div className="mono">{drawings.length}</div>
            <div className="small-label">BIAS AUDIT</div>
            <div className={session?.contaminated?'warning':'ok'}>{session?.contaminated?'REWIND DETECTED':'NO REWIND'}</div>
            <label className="blind"><input type="checkbox" checked={blind} onChange={e=>setBlind(e.target.checked)}/> Hide date / asset</label>
            <div className="note">Blind toggle hides labels only. It is NOT certified blind testing: price patterns may reveal history.</div>
          </aside>
        </div>
        <div className="playback">
          <button className="accent" disabled={!session} onClick={()=>play(!playing)}>{playing?'Pause':'Play'}</button>
          <select aria-label="Speed" title="1x waits one second per active interval" value={speed} onChange={e=>rate(+e.target.value)}>
            {[.25,.5,1,2,5,10,20].map(x=><option key={x} value={x}>{x}×</option>)}
          </select>
          {[-50,-20,-10,-5,-1,1,5,10,20,50].filter(n=>n>0||!session?.strict).map(n=>
            <button key={n} disabled={busy||!session} onClick={()=>{play(false);step(n)}}>{n>0?'+':''}{n}</button>)}
          {!session?.strict&&<button aria-expanded={review} onClick={()=>showReview(!review)}><FlaskConical/>Review</button>}
          <span className="muted">{tf} per step · 1× waits 1 second</span>
        </div>
        {review&&!session?.strict&&<ResearchPanel orders={orders} drawings={drawings} candles={candles} session={session}
          timeframe={tf} isDemo={Boolean(datasets.find(d=>d.id===session?.dataset_id)?.is_demo)}
          selectedDrawing={selectedDrawing} onSelectDrawing={setSelectedDrawing}/>}
      </section>}
    </main>
  </div>;
}
