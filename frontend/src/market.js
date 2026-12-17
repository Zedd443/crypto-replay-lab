import {TF_MILLISECONDS as widths} from './ghostScenario.js';
import {combineBars} from './conditions.js';
const native=tf=>({'7m':'1m','10m':'5m','45m':'15m'})[tf]||tf;
export const intervals=['1m','5m','7m','10m','15m','30m','45m','1h','2h','4h','8h','1d','1w'];
export const keyOf=(symbol,tf)=>'binance:um:'+symbol+':'+tf;
export function parseBar(row,tf,complete){
  const [time,open,high,low,close,volume,end]=row.map(Number);
  const width=widths[tf];
  if(!Number.isSafeInteger(time)||time<=0||(time+(tf==='1w'?259200000:0))%width||
    end!==time+width-1||![open,high,low,close,volume].every(Number.isFinite)||
    low<=0||low>Math.min(open,close)||high<Math.max(open,close)||volume<0)
    throw Error('Malformed Binance candle');
  return {time,open,high,low,close,volume,complete};
}
export function merge(bars,next,tf){
  const last=bars.at(-1);
  if(!last)return [next];
  if(next.time<last.time)return bars;
  if(next.time===last.time){
    if(last.complete||next.volume<last.volume)return bars;
    return [...bars.slice(0,-1),next];
  }
  if(next.time-last.time!==widths[tf]||!last.complete)throw Error('Gap in stream');
  return [...bars.slice(-1199),next];
}
export async function history(symbol,tf,signal,limit=499,endTime){
  if(!/^[A-Z0-9]{2,20}USDT$/.test(symbol)||!intervals.includes(tf))throw Error('Invalid symbol or interval');
  const source=native(tf);
  if(source!==tf)return combineBars(await history(symbol,source,signal,Math.min(1000,limit*widths[tf]/widths[source]),endTime),source,tf);
  const params=new URLSearchParams({symbol,interval:tf,limit});
  if(endTime)params.set('endTime',endTime);
  const res=await fetch('https://fapi.binance.com/fapi/v1/klines?'+params,{signal});
  if(!res.ok)throw Object.assign(Error('Binance HTTP '+res.status),{status:res.status,delay:Number(res.headers.get('retry-after'))*1000});
  const rows=await res.json();
  if(!rows.length)throw Error('No history');
  return rows.map((row,i)=>{
    if(i&&+row[0]-rows[i-1][0]!==widths[tf])throw Error('Gap in history');
    return parseBar(row,tf,i<rows.length-1||!!endTime||+row[6]<Date.now()-2000);
  });
}
export function cache(key,bars){
  try{
    const keys=JSON.parse(localStorage.getItem('um:keys')||'[]').filter(k=>k!==key);
    while(keys.length>=10)localStorage.removeItem('um:'+keys.shift());
    localStorage.setItem('um:keys',JSON.stringify([...keys,key]));
    localStorage.setItem('um:'+key,JSON.stringify(bars.slice(-500)));
  }catch{/* Storage may be unavailable. */}
}
// One subscription per mounted instrument. REST and buffered packets never emit trading events.
export function connect(symbol,tf,publish,onTick){
  const source=native(tf);
  if(source!==tf)return connect(symbol,source,state=>publish({...state,bars:combineBars(state.bars,source,tf)}),
    (bar,prev,time,rows)=>{
      const combined=combineBars(rows,source,tf);
      if(combined.at(-1)?.time===Math.floor(bar.time/widths[tf])*widths[tf])
        onTick(combined.at(-1),combined.at(-2),time,combined);
    });
  const key=keyOf(symbol,tf);
  let bars=[],attempt=0,disposed=false,retry,release,lastUpdate=0;
  try{bars=JSON.parse(localStorage.getItem('um:'+key)||'[]')}catch{}
  const emit=(status,error='')=>publish({bars,status,error,lastUpdate});
  function start(){
    const controller=new AbortController();
    let disconnected=false,socket,ready=false,ended=false,buffer=[],lastEvent=0;
    const watchdog=setInterval(()=>{
      if(Date.now()-lastUpdate>15000)fail(Error('No recent stream updates'));
    },1500);
    lastUpdate=Date.now();
    release=()=>{
      ended=true;clearInterval(watchdog);controller.abort();socket?.close();
    };
    function fail(error){
      if(disposed||ended)return;
      release();
      const terminal=[400,403,418,451].includes(error.status);
      emit(terminal||!bars.length?'Offline':'Stale',error.message);
      if(!terminal)retry=setTimeout(start,Math.max(error.delay||0,error.status===429?60000:0,
        Math.min(30000,1000*2**Math.min(attempt++,5))+Math.random()*500));
    }
    function handle({E,k,s},buffered=false){
      if(s!==symbol||k?.i!==tf||!Number.isSafeInteger(E)||E<=lastEvent||Math.abs(Date.now()-E)>15000)return;
      lastEvent=E;
      const next=parseBar([k.t,k.o,k.h,k.l,k.c,k.v,k.T],tf,k.x===true);
      const previous=bars.at(-1);
      const updated=merge(bars,next,tf);
      if(updated===bars)return;
      bars=updated;
      lastUpdate=Date.now();attempt=0;
      if(next.complete)cache(key,bars);
      if(!buffered)onTick(next,previous,E,bars);
      emit('Live');
    }
    emit('Reconnecting');
    try{
      socket=new WebSocket('wss://fstream.binance.com/market/ws/'+symbol.toLowerCase()+'@kline_'+tf);
      socket.onclose=socket.onerror=()=>{disconnected=true;if(ready)fail(Error('Stream disconnected'))};
      socket.onmessage=e=>{
        if(ended)return;
        try{
          const event=JSON.parse(e.data);
          if(ready)handle(event);
          else if(buffer.length<128)buffer.push(event);
          else fail(Error('History timeout'));
        }catch(err){fail(err)}
      };
      history(symbol,tf,controller.signal).then(data=>{
        if(ended)return;
        bars=data;cache(key,bars);emit('Reconnecting');
        ready=true;
        if(disconnected)return fail(Error('Stream disconnected'));
        buffer.forEach(event=>handle(event,true));buffer=[];
      }).catch(fail);
    }catch(err){fail(err)}
  }
  start();
  return ()=>{disposed=true;clearTimeout(retry);release()};
}
