export function chartRows(candles,type){
 let previous;
 return candles.map(({time,open,high,low,close})=>{
   time/=1000;
   if(type==='Line'||type==='Area')return {time,value:close};
   if(type==='Heikin Ashi'){
     const value=(open+high+low+close)/4;
     open=previous?(previous.open+previous.close)/2:(open+close)/2;
     close=value;high=Math.max(open,high);low=Math.min(open,low);
   }
   previous={time,open,high,low,close};return previous;
 });
}
