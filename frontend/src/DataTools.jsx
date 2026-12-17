import React,{useEffect,useRef,useState} from 'react';

const day=86400000;
export default function DataTools({symbol,refresh,resume,create,busy,session}){
 const [start,from]=useState(''),[end,to]=useState('');
 const [status,show]=useState(''),[active,toggle]=useState(false);
 const [sessions,list]=useState([]);
 const [bookmarks,save]=useState(()=>JSON.parse(localStorage.getItem('replay-bookmarks')||'[]'));
 const controller=useRef();
 const days=1+(Date.parse(end)-Date.parse(start))/day;
 useEffect(()=>{
   const stop=new AbortController();
   fetch('/api/sessions',{signal:stop.signal}).then(r=>r.json()).then(list).catch(e=>{if(!stop.signal.aborted)show(e.message)});
   return ()=>{stop.abort();controller.current?.abort()};
 },[session?.id]);
 async function download(){
   const c=new AbortController();controller.current=c;toggle(true);
   try{
     const chunks=[];
     for(let i=0;i<days;i++){
       const date=new Date(Date.parse(start)+day*i).toISOString().slice(0,10);
       show('Downloading '+date+' · '+(i+1)+' / '+days);
       const r=await fetch('/api/archive/'+encodeURIComponent(symbol.toUpperCase())+'/'+date,{signal:c.signal});
       if(!r.ok)throw Error((await r.json()).error);
       chunks.push(await r.text(),'\n');
     }
     const form=new FormData();form.set('symbol',symbol);form.set('file',new Blob(chunks),'archive.csv');
     show('Importing…');
     const r=await fetch('/api/datasets/import',{method:'POST',body:form,signal:c.signal});
     const data=await r.json();
     if(!r.ok)throw Error(data.error);
     await refresh(data.id);
     show('Imported '+data.candles+' bars · '+data.gap_count+' gaps');
   }catch(e){show(c.signal.aborted?'Cancelled':e.message)}
   finally{toggle(false)}
 }
 function mark(next){save(next);localStorage.setItem('replay-bookmarks',JSON.stringify(next))}
 return <>
   <div className="data-actions">
    <strong>Daily archive · {symbol} · 1m</strong>
    <label>First UTC day<input type="date" value={start} onChange={e=>from(e.target.value)}/></label>
    <label>Last UTC day<input type="date" value={end} onChange={e=>to(e.target.value)}/></label>
    <button disabled={busy||active||!(days>0&&days<=90)||Date.parse(end)>=Math.floor(Date.now()/day)*day}
      onClick={download}>Download {days>0?'~'+(.2*days).toFixed(1)+' MB':''}</button>
    {active&&<button onClick={()=>controller.current.abort()}>Cancel</button>}
   </div>
   <p role="status">{status||'1–90 completed days per import. Recent archives may be delayed.'}</p>
   <div className="data-actions">
    <label>Resume session<select value="" disabled={busy} onChange={e=>resume(e.target.value)}>
      <option disabled value="">Select saved run</option>
      {sessions.map(s=><option key={s.id} value={s.id}>{s.symbol} · {s.strict?'Strict':'Explore'} · {s.id.slice(0,8)} · {new Date(s.clock_ms).toISOString().slice(0,16)}</option>)}
    </select></label>
    <button disabled={!session||busy} onClick={()=>mark([...bookmarks,{id:session.id,dataset:session.dataset_id,time:session.clock_ms}])}>Bookmark cursor</button>
    <button disabled={!session||busy} onClick={()=>create(session.dataset_id,session.clock_ms)}>Duplicate at cursor</button>
    <button disabled={!session||busy||!localStorage.getItem('start:'+session?.id)}
      onClick={()=>create(session.dataset_id,+localStorage.getItem('start:'+session.id))}>Restart as new run</button>
   </div>
   {bookmarks.map((b,i)=><p key={i}>
    <button disabled={busy} onClick={()=>create(b.dataset,b.time)}>New run · {b.id.slice(0,8)} · {new Date(b.time).toISOString()}</button>
    <button onClick={()=>mark(bookmarks.filter((_,j)=>i!==j))}>Remove bookmark</button>
   </p>)}
 </>;
}
