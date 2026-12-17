import {calculateIndicator} from '../frontend/src/indicators.js';
import {performance} from 'node:perf_hooks';
const stored=Array.from({length:100000},(_,i)=>({time:i*60000,open:100,close:100+Math.sin(i),low:98,high:102,volume:i%30+1,complete:true}));
const selected=['sma','ema','bands','donchian','vwma','atr','rsi','obv','stochastic','macd'];
const times=[];
for(let i=0;i<120;i++){
 const bars=stored.slice(98000+i,99200+i);
 const t=performance.now();
 for(const id of selected)calculateIndicator(id,bars);
 times.push(performance.now()-t);
 if(i%30===29)console.log(i+1,'heap MiB',Math.round(process.memoryUsage().heapUsed/1048576));
}
times.sort((a,b)=>a-b);
console.log('Median and p95 ms',times[60],times[114]);
