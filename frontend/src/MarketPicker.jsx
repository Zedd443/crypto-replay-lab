import React,{useEffect,useRef,useState} from 'react';
import {Search,Star,X,ChevronDown,ChartCandlestick} from 'lucide-react';

const popular='BTC ETH SOL BNB XRP DOGE ADA LINK AVAX SUI LTC BCH TRX NEAR AAVE DOT UNI ARB OP WIF'.split(' ').map(s=>s+'USDT');
let directory=[],updated=0;
export default function MarketPicker({symbol,pick,watch,setWatch}){
  const dialog=useRef(null);
  const [open,setOpen]=useState(false),[query,search]=useState(''),[saved,filter]=useState(false);
  const [symbols,list]=useState(directory),[error,fail]=useState(false);
  function show(){search('');filter(false);setOpen(true)}
  useEffect(()=>{
    const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();show()}};
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{
    if(!open)return;
    dialog.current.showModal();
    dialog.current.querySelector('input').focus();
    if(Date.now()-updated<300000)return;
    const c=new AbortController();
    fail(false);
    fetch('https://fapi.binance.com/fapi/v1/exchangeInfo',{signal:c.signal})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>{
        const names=data.symbols.filter(s=>s.status==='TRADING'&&s.contractType==='PERPETUAL'&&
          s.quoteAsset==='USDT'&&/^[A-Z0-9]{2,20}USDT$/.test(s.symbol)).map(s=>s.symbol).sort();
        if(!names.length)throw Error();
        if(c.signal.aborted)return;
        const first=popular.filter(x=>names.includes(x));
        directory=[...first,...names.filter(x=>!first.includes(x))];
        updated=Date.now();list(directory);
      }).catch(()=>{if(!c.signal.aborted)fail(true)});
    return ()=>c.abort();
  },[open]);
  const term=query.trim().toUpperCase().replace(/[ /-]/g,'');
  const names=saved?watch:symbols.length?symbols:[...new Set([...popular,...watch])];
  const rows=names.filter(x=>x.includes(term));
  if(term)rows.sort((a,b)=>a.indexOf(term)-b.indexOf(term)||a.length-b.length);
  if(!rows.length&&!saved&&!symbols.length&&/^[A-Z0-9]{2,20}USDT$/.test(term))rows.push(term);
  function choose(name){pick(name);dialog.current.close()}
  return <>
    <button className="pair" aria-haspopup="dialog" title="Switch market (Ctrl+K)" onClick={show}>
      <ChartCandlestick/>{symbol}<ChevronDown/>
    </button>
    <dialog ref={dialog} className="pair-menu" aria-label="Switch market" onClose={()=>setOpen(false)}
      onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
      <div>
        <header><strong>Markets</strong><button aria-label="Close markets" onClick={()=>dialog.current.close()}><X/></button></header>
        <label><Search/><input aria-label="Find market" placeholder="Search coin or pair" value={query}
          onKeyDown={e=>{if(e.key==='Enter'&&rows.length)choose(rows[0])}} onChange={e=>search(e.target.value)}/></label>
        <div className="switcher"><button aria-pressed={!saved} onClick={()=>filter(false)}>USDT perpetual</button>
          <button aria-pressed={saved} onClick={()=>filter(true)}>Watchlist · {watch.length}</button></div>
        <small>Binance USDⓈ-M · {error?'Directory unavailable · saved or suggested pairs':symbols.length?rows.length+' markets':'Loading markets…'}</small>
        <section key={term+saved}>
          {!rows.length&&<p>{saved?'Star a market to add it here.':'No matching markets'}</p>}
          {rows.map(name=>{
            const pinned=watch.includes(name);
            return <div key={name}>
              <button aria-label={'Watch '+name} aria-pressed={pinned} disabled={!pinned&&watch.length>=20}
                title={pinned?'Remove from watchlist':watch.length>=20?'Watchlist full (20)':'Add to watchlist'}
                onClick={()=>setWatch(pinned?watch.filter(x=>x!==name):[...watch,name])}><Star fill={pinned?'currentColor':'none'}/></button>
              <button aria-current={name===symbol} onClick={()=>choose(name)}>{name}<small>Perpetual</small></button>
            </div>
          })}
        </section>
      </div>
    </dialog>
  </>;
}
