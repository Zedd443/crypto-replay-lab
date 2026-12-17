import {calculateIndicator} from './indicators.js';
import {TF_MILLISECONDS as width} from './ghostScenario.js';
export function aggregateClosed(bars,from,to){
 const base=width[from],span=width[to];
 if(!span||!base||span%base)throw RangeError('Use a divisible interval');
 const out=[];
 let bar;
 const offset=to==='1w'?259200000:0;
 for(const b of bars){
   if(!b.complete)continue;
   const t=Math.floor((b.time+offset)/span)*span-offset;
   if(t===b.time)bar={...b};
   else if(bar&&bar.time===t&&bar.end===b.time){
     bar.close=b.close;bar.high=Math.max(bar.high,b.high);
     bar.low=Math.min(bar.low,b.low);bar.volume+=b.volume;
   }else{bar=null;continue}
   bar.end=b.time+base;
   if(bar.end===t+span)out.push(bar);
 }
 return out;
}
export function check(rule,bars,tf){
 const c=bars.at(-1),p=bars.at(-2);
 if(!c?.complete||!p?.complete||p.time+width[tf]!==c.time)return false;
 const {direction,level,line}=rule;
 const value=(id,rows)=>calculateIndicator(id,rows).series[0].points.at(-1)?.value;
 const y=t=>line.price+(line.end_price-line.price)*(t-line.anchor_start)/(line.anchor_end-line.anchor_start);
 let ok=false;
 switch(direction){
   case 'above':ok=c.close>level;break;
   case 'below':ok=c.close<level;break;
   case 'cross above':ok=p.close<=level&&c.close>level;break;
   case 'cross below':ok=p.close>=level&&c.close<level;break;
   case 'volume above':ok=c.volume>level;break;
   case 'ATR above':ok=value('atr',bars)>level;break;
   case 'RSI above':ok=value('rsi',bars)>level;break;
   case 'EMA cross':ok=p.close<=value('ema',bars.slice(0,-1))&&c.close>value('ema',bars);break;
   case 'trend break':ok=!!line&&p.close<=y(p.time)&&c.close>y(c.time);break;
 }
 if(!rule.higher)return ok;
 const higher=aggregateClosed(bars,tf,rule.higher);
 const rsi=value('rsi',higher);
 if(!Number.isFinite(rsi)||higher.at(-1).end<=c.time+width[tf]-width[rule.higher])return false;
 return rule.join==='OR'?ok||rsi>50:ok&&rsi>50;
}

// Include a forming tail only when every contributing base bar from the UTC
// bucket boundary exists. Never reconstruct an unknown opening price.
export function combineBars(rows,from,to){
 if(from===to)return rows;
 const out=aggregateClosed(rows,from,to);
 const span=width[to],base=width[from],last=rows.at(-1);
 if(!last)return out;
 const time=Math.floor(last.time/span)*span;
 if(out.at(-1)?.time===time)return out;
 const group=rows.filter(b=>b.time>=time);
 if(group.every((b,i)=>b.time===time+base*i))
   out.push({time,open:group[0].open,close:last.close,volume:group.reduce((s,b)=>s+b.volume,0),
     high:Math.max(...group.map(b=>b.high)),low:Math.min(...group.map(b=>b.low)),complete:false});
 return out;
}
