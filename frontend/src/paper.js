// A live observation is a point (OHLC all equal). Replay passes closed base bars.
// Each event is consumed once. A pending entry inside a range has no known
// ordering against the other extreme, so only a subsequent observation can exit.
const sign=p=>p.side==='long'?1:-1;
const hit=(p,price,target)=>sign(p)*(price-target)>=0;
function fill(p,price,time){
 const dir=sign(p),entry=price*(1+dir*p.slip/10000);
 return {...p,status:'open',entry_price:entry,entry_ms:time,
   initialRisk:entry*p.sl/100*p.quantity,initialSize:p.quantity,
   stop_loss:entry*(1-dir*p.sl/100),take_profit:entry*(1+dir*p.tp/100),mfe:0,mae:0};
}
export function makeOrder(spec,mark,time){
 const {side,type,quantity,trigger,sl,tp,bps,slip,trail}=spec;
 if(!['long','short'].includes(side)||!['market','limit','stop'].includes(type)||
   ![quantity,mark,sl,tp,bps,slip,trail,time].every(Number.isFinite)||quantity<=0||quantity>1e9||
   mark<=0||sl<=0||sl>=100||tp<=0||tp>=100||bps<0||bps>1000||slip<0||slip>1000||trail<0||trail>=100)
    throw Error('Check size, costs and levels');
 const p={...spec,id:crypto.randomUUID(),mode:'bracket',status:'pending',created:time,last:time};
 if(type==='market')return fill(p,mark,time);
 if(!Number.isFinite(trigger)||trigger<=0||trigger===mark||hit(p,mark,trigger)!==(type==='limit'))
   throw Error('Long limits and short stops must be below price. Short limits and long stops must be above.');
 return p;
}
export function exit(p,price,time,reason,fraction=1,ambiguous=false){
 if(p.status!=='open'||!(fraction>0&&fraction<=1)||!(price>0)||time<p.entry_ms)throw Error('Invalid exit');
 const quantity=p.quantity*fraction;
 const px=price*(1-sign(p)*(p.slip||0)/10000);
 const gross=sign(p)*(px-p.entry_price)*quantity,fees=(px+p.entry_price)*quantity*p.bps/10000;
 const closed={...p,quantity,status:'closed',exit_ms:time,exit_price:px,exit_reason:reason,
    ambiguous,gross,fees,pnl:gross-fees,r:p.initialRisk?(gross-fees)/p.initialRisk:null};
 if(fraction===1)return [closed];
 return [{...closed,id:p.id+'-'+p.quantity},{...p,last:time,quantity:p.quantity-quantity}];
}
export function advance(p,b){
 if(!p||p.status==='closed'||b.time<=p.last)return [p];
 const dir=sign(p),best=dir>0?b.high:b.low,worst=dir>0?b.low:b.high;
 if(p.status==='pending'){
   const limit=p.type==='limit';
   const crossed=x=>dir*(x-p.trigger)*(limit?-1:1)>=0;
   if(!crossed(limit?worst:best))return [p];
   const atOpen=crossed(b.open);
   const filled=fill({...p,last:b.time,slip:limit?0:p.slip},atOpen?b.open:p.trigger,b.time);
   p={...filled,slip:p.slip};
   if(!atOpen)return [{...p,ambiguousEntry:true}];
 }
 p={...p,last:b.time};
 if(hit(p,p.stop_loss,b.open))return exit(p,b.open,b.time,'sl');
 if(hit(p,b.open,p.take_profit))return exit(p,b.open,b.time,'tp');
 const stop=hit(p,p.stop_loss,worst),take=hit(p,best,p.take_profit);
 if(stop)return exit(p,p.stop_loss,b.time,'sl',1,take);
 if(take){
   if(!p.split)return exit(p,p.take_profit,b.time,'tp');
   const [part,rest]=exit(p,(p.entry_price+p.take_profit)/2,b.time,'tp1',.5);
   return [part,...exit(rest,p.take_profit,b.time,'tp')];
 }
 p.mfe=Math.max(p.mfe||0,dir*(best-p.entry_price));
 p.mae=Math.max(p.mae||0,dir*(p.entry_price-worst));
 if(p.trail){
   const level=best*(1-dir*p.trail/100);
   if(hit(p,level,p.stop_loss))p.stop_loss=level;
 }
 if(p.split&&hit(p,best,(p.entry_price+p.take_profit)/2)){
   const [part,rest]=exit(p,b.open===best?best:(p.entry_price+p.take_profit)/2,b.time,'tp1',.5);
   return [part,{...rest,split:false}];
 }
 return [p];
}
export function consume(orders,bars){
 if(!orders.length||orders.at(-1).status==='closed')return orders;
 let next=orders.slice(0,-1),current=orders.at(-1);
 for(const b of bars){
   const result=advance(current,b);
   current=result.pop();next.push(...result);
   if(current.status==='closed')break;
 }
 return [...next,current];
}
