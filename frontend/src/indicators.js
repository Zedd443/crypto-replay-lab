import {studies,studyValues} from './studies.js';
// All calculations read the visible prefix at or before the plotted candle.
export const EXTERNAL_RULES=['paperOBV','paperChannel','paperBandMA','redditBB','redditVWAP'];
export const FIXED_RULES=['dcTrend','goldenCross','ft001','ftTema','qpExtremes'];
export const INDICATORS = [
  ['paperOBV','Deprez · OBV moving averages','marker','Source rules'],
  ['paperChannel','Deprez · Narrow channel breakout','marker','Source rules'],
  ['paperBandMA','Banded MA · cost filter','marker','Source rules'],
  ['redditBB','Community · Bollinger breakout','marker','Source rules'],
  ['redditVWAP','Community · BB + VWAP momentum','marker','Source rules'],
  ['ftTema','Freqtrade · RSI + TEMA guard','marker','Source rules'],
  ['qpExtremes','QuantPedia · 10-bar extremes','marker','Source rules'],
  ['dcTrend','Donchian 20/10 + EMA 200','marker','Source rules'],
  ['goldenCross','SMA 50/200 cross','marker','Source rules'],
  ['ft001','Freqtrade 001 · EMA + Heikin Ashi','marker','Source rules'],
  ...Object.values(studies).map(s=>[s.id,s.name,s.pane,s.category]),
  ['sma','SMA 20','overlay'], ['ema','EMA 50','overlay'],
  ['bands','Bollinger Bands 20 / 2','overlay'], ['donchian','Donchian 20','overlay'],
  ['vwma','VWMA 20','overlay'], ['rsi','RSI 14','pane'], ['atr','ATR 14','pane'],
  ['macd','MACD 12 / 26 / 9','pane'], ['adx','ADX 14','pane'],
  ['obv','On-Balance Volume','pane'], ['stochastic','Stochastic 14 / 3','pane'],
  ['bos','Structure break (confirmed)','marker'], ['fvg','Three-candle FVG','marker'],
  ['sweep','Pivot liquidity sweep','marker'], ['displacement','ATR displacement','marker'],
  ['confluence','Sweep + displacement + FVG (proxy)','marker'],
];

export const INDICATOR_SETTINGS={
  paperOBV:[['length','Slow OBV MA period',50,10,200]],
  paperChannel:[['length','Channel bars',20,5,100],['threshold','Maximum channel width %',3,.25,20]],
  paperBandMA:[['length','SMA period',20,5,200],['threshold','Buffer %',1,0,10]],
  redditBB:[['length','Bollinger period',42,10,100],['deviation','Standard deviations',2.5,.5,5]],
  redditVWAP:[['length','Bollinger period',42,10,100],['deviation','Standard deviations',2.5,.5,5],['threshold','ADX minimum',45,10,60]],
  ...Object.fromEntries(Object.values(studies).map(s=>[s.id,[['length','Period',s.length,10,100]]])),
  kalman:[['length','Filter window (bars)',20,10,100],['ratio','Noise ratio Q/R',.05,.0001,10]],
  sma:[['length','Period',20,2,400]],ema:[['length','Period',50,2,400]],
  bands:[['length','Period',20,2,400],['deviation','Standard deviation',2,0.2,6]],
  donchian:[['length','Period',20,2,400]],vwma:[['length','Period',20,2,400]],
  rsi:[['length','Period',14,2,100]],atr:[['length','Period',14,2,100]],
  macd:[['fast','Fast EMA',12,2,100],['slow','Slow EMA',26,3,200],['signal','Signal',9,2,100]],
  adx:[['length','Period',14,2,100]],
  stochastic:[['length','Lookback',14,2,100],['smooth','Signal smoothing',3,2,40]],
  bos:[['pivot','Pivot right/left bars',2,1,12]],
  fvg:[['minGap','Minimum gap (percent)',0,0,10]],
  sweep:[['pivot','Pivot confirmation bars',2,1,12]],
  displacement:[['length','ATR period',14,2,100],['threshold','Body / ATR threshold',1.2,0.2,8]],
  confluence:[['pivot','Pivot confirmation bars',2,1,12],['length','ATR period',14,2,100],
    ['threshold','Displacement / ATR',1.2,0.2,8],['window','Window (bars)',8,1,80]],
};
export const DEFAULT_INDICATOR_OPTIONS=Object.fromEntries(Object.entries(INDICATOR_SETTINGS).map(
  ([id,defs])=>[id,Object.fromEntries(defs.map(([key,,value])=>[key,value]))]));
const mean = values => values.reduce((total,value)=>total+value,0)/values.length;
const rolling = (values,length,calculate) => values.map((_,i)=>{
  if(i+1<length)return null;
  const window=values.slice(i+1-length,i+1);
  return window.every(Number.isFinite)?calculate(window,i):null;
});

function smooth(values, length, alpha) {
  let previous = null;
  const seed = [];
  return values.map(value=>{
    if(!Number.isFinite(value))return null;
    if(previous===null){
      seed.push(value);
      if(seed.length<length)return null;
      previous=mean(seed);
    }else{
      previous+=alpha*(value-previous);
    }
    return previous;
  });
}

const ema = (values,length) => smooth(values,length,2/(length+1));
const wilder = (values,length) => smooth(values,length,1/length);

function range(candles){
  return candles.map((c,i)=>i===0?null:Math.max(c.high-c.low,
    Math.abs(c.high-candles[i-1].close),Math.abs(c.low-candles[i-1].close)));
}

function marker(c,bull,text){
  return {time:c.time/1000,position:bull?'belowBar':'aboveBar',
    shape:bull?'arrowUp':'arrowDown',color:bull?'#4fd3ac':'#f59186',text};
}

function structure(candles,pivotLength=2){
  let high=null,low=null;
  const markers=[];
  for(let i=2*pivotLength;i<candles.length;i++){
    const current=candles[i];
    if(!current.complete)continue;
    const pivot=candles[i-pivotLength];
    const neighbors=candles.slice(i-2*pivotLength,i+1).filter(c=>c!==pivot);
    if(!neighbors.every(c=>c.complete))continue;
    if(neighbors.every(c=>pivot.high>c.high))high=pivot.high;
    if(neighbors.every(c=>pivot.low<c.low))low=pivot.low;
    if(high!==null && current.close>high){
      markers.push(marker(current,true,'BOS'));high=null;
    }else if(low!==null && current.close<low){
      markers.push(marker(current,false,'BOS'));low=null;
    }
  }
  return markers;
}

function gaps(candles,minGap=0){
  const markers=[];
  for(let i=2;i<candles.length;i++){
    const current=candles[i], first=candles[i-2];
    if(!current.complete)continue;
    if(current.low>first.high*(1+minGap/100))markers.push(marker(current,true,'FVG'));
    if(current.high<first.low*(1-minGap/100))markers.push(marker(current,false,'FVG'));
  }
  return markers;
}

function pivotSweeps(candles,left=2){
  const marks=[];let high=null,low=null;
  for(let i=2*left;i<candles.length;i++){
    const c=candles[i],pivot=candles[i-left];
    if(!c.complete)continue;
    const neighbors=candles.slice(i-2*left,i+1).filter(x=>x!==pivot);
    if(!neighbors.every(x=>x.complete))continue;
    if(neighbors.every(x=>pivot.high>x.high))high=pivot.high;
    if(neighbors.every(x=>pivot.low<x.low))low=pivot.low;
    // Wicks cross confirmed historical pivots, close returns inside.
    if(high!=null&&c.high>high&&c.close<high){
      marks.push(marker(c,false,'Sweep H'));high=null;
    }
    if(low!=null&&c.low<low&&c.close>low){
      marks.push(marker(c,true,'Sweep L'));low=null;
    }
  }
  return marks;
}
function displacements(candles,length=14,threshold=1.2){
  const tr=wilder(range(candles),length);const marks=[];
  candles.forEach((c,i)=>{
    if(!c.complete||!Number.isFinite(tr[i])||tr[i]<=0)return;
    if(Math.abs(c.close-c.open)/tr[i]>=threshold){
      marks.push(marker(c,c.close>c.open,'Disp'));
    }
  });
  return marks;
}
// Fixed signal benchmarks. Controls change only the named entry condition.
// Orders use actual next opens, never synthetic Heikin Ashi prices.
function sourceSignals(id,bars,control){
  const close=bars.map(b=>b.close), signals=[];
  if(id==='ftTema'){
    const e1=ema(close,9),e2=ema(e1,9),e3=ema(e2,9);
    const tema=e3.map((v,i)=>v===null?null:3*(e1[i]-e2[i])+v);
    const mid=rolling(bars.map(b=>(b.high+b.low+b.close)/3),20,mean);
    const rsi=new Map(calculateIndicator('rsi',bars,{length:14}).series[0].points.map(x=>[x.time,x.value]));
    for(let i=1;i<bars.length;i++){
      const b=bars[i],prev=rsi.get(bars[i-1].time/1000),now=rsi.get(b.time/1000);
      if(!b.complete||b.volume<=0||!Number.isFinite(tema[i-1])||!Number.isFinite(prev)||!Number.isFinite(now))continue;
      const buy=prev<=30&&now>30&&(control||(tema[i]<=mid[i]&&tema[i]>tema[i-1]));
      const sell=prev<=70&&now>70&&tema[i]>mid[i]&&tema[i]<tema[i-1];
      if(buy!==sell)signals.push(marker(b,buy,buy?'BUY':'SELL'));
    }
    return {markers:signals};
  }
  if(id==='qpExtremes'){
    // Hold while at a rolling closing-price extreme. Equal values count once.
    let active=false;
    for(let i=9;i<bars.length;i++){
      if(!bars[i].complete)continue;
      const window=close.slice(i-9,i+1);
      const hold=close[i]===Math.max(...window)||(!control&&close[i]===Math.min(...window));
      if(hold!==active)signals.push(marker(bars[i],hold,hold?'BUY':'SELL'));
      active=hold;
    }
    return {markers:signals};
  }
  const dc=id==='dcTrend', ft=id==='ft001';
  const slow=dc?ema(close,200):ft?ema(close,50):rolling(close,200,mean);
  const fast=dc?null:ft?ema(close,20):control?close:rolling(close,50,mean);
  const trend=ft?ema(close,100):null;
  let haOpen,haClose;
  for(let i=0;i<bars.length;i++){
    const b=bars[i];
    if(!b.complete)continue;
    if(ft){
      haOpen=i?(haOpen+haClose)/2:(b.open+b.close)/2;
      haClose=(b.open+b.high+b.low+b.close)/4;
    }
    if(!i||!Number.isFinite(slow[i-1])||(ft&&!Number.isFinite(trend[i-1])))continue;
    let buy,sell;
    if(dc){
      buy=(control||b.close>slow[i])&&b.close>Math.max(...bars.slice(i-20,i).map(x=>x.high));
      sell=b.close<Math.min(...bars.slice(i-10,i).map(x=>x.low));
    }else{
      buy=fast[i-1]<=slow[i-1]&&fast[i]>slow[i]&&(!ft||control||(haClose>fast[i]&&haClose>haOpen));
      sell=ft?slow[i-1]<=trend[i-1]&&slow[i]>trend[i]&&haClose<fast[i]&&haClose<haOpen:
        fast[i-1]>=slow[i-1]&&fast[i]<slow[i];
    }
    if(buy!==sell)signals.push(marker(b,!!buy,buy?'BUY':'SELL'));
  }
  return {markers:signals};
}

// Source-derived hypotheses. The community VWAP is explicitly a UTC-day
// session VWAP; the published post did not specify its reset convention.
function externalSignals(id,bars,p){
  const close=bars.map(b=>b.close),out=[];
  const meanLine=rolling(close,p.length,mean);
  let a,b,adx,rsi,vwap;
  if(id==='paperOBV'){
    let total=0;
    const obv=close.map((c,i)=>i?(total+=Math.sign(c-close[i-1])*bars[i].volume):0);
    a=rolling(obv,Math.max(2,Math.round(p.length/5)),mean);b=rolling(obv,p.length,mean);
  }
  if(id==='redditBB'||id==='redditVWAP'){
    a=rolling(close,p.length,(w,i)=>Math.sqrt(mean(w.map(c=>(c-meanLine[i])**2))));
    if(id==='redditVWAP'){
      const line=id=>new Map(calculateIndicator(id,bars,{length:5}).series[0].points.map(q=>[q.time,q.value]));
      adx=line('adx');rsi=line('rsi');
      let day=-1,v=0,pv=0;
      vwap=bars.map(c=>{const d=Math.floor(c.time/86400000);if(d!==day){day=d;v=0;pv=0}
        v+=c.volume;pv+=c.volume*(c.high+c.low+c.close)/3;return v?pv/v:null});
    }
  }
  for(let i=1;i<bars.length;i++){
    if(!bars[i].complete)continue;
    const c=close[i];let buy=false,sell=false;
    if(id==='paperOBV'){
      if(!Number.isFinite(b[i])||!Number.isFinite(b[i-1]))continue;
      buy=a[i-1]<=b[i-1]&&a[i]>b[i];sell=a[i-1]>=b[i-1]&&a[i]<b[i];
    }else if(id==='paperChannel'){
      if(i<p.length)continue;
      const w=close.slice(i-p.length,i),hi=Math.max(...w),lo=Math.min(...w);
      if(!p.control&&100*(hi-lo)/hi>p.threshold)continue;
      buy=c>hi;sell=c<lo;
    }else if(id==='paperBandMA'){
      if(!Number.isFinite(meanLine[i])||!Number.isFinite(meanLine[i-1]))continue;
      const k=p.control?0:p.threshold/100;
      buy=close[i-1]<=meanLine[i-1]*(1+k)&&c>meanLine[i]*(1+k);
      sell=close[i-1]>=meanLine[i-1]*(1-k)&&c<meanLine[i]*(1-k);
    }else{
      if(!Number.isFinite(a[i])||a[i]===0)continue;
      buy=c>=meanLine[i]+p.deviation*a[i];sell=c<=meanLine[i]-p.deviation*a[i];
      if(id==='redditVWAP'&&!p.control&&i>=5){
        const w=vwap.slice(i-5,i+1),up=w.every((v,j)=>Number.isFinite(v)&&close[i-5+j]>v),down=w.every((v,j)=>Number.isFinite(v)&&close[i-5+j]<v);
        const t=bars[i].time/1000;
        buy=buy||(up&&adx.get(t)>p.threshold&&rsi.get(t)>55);
        sell=sell||(down&&adx.get(t)>p.threshold&&rsi.get(t)<45);
      }
    }
    if(buy!==sell)out.push(marker(bars[i],buy,buy?'BUY':'SELL'));
  }
  return {markers:out};
}

export function calculateIndicator(id,candles,options={}){
  if(FIXED_RULES.includes(id))return sourceSignals(id,candles,options.control===true);
  const defaults=DEFAULT_INDICATOR_OPTIONS[id]||{};
  const p={...defaults,...options};
  for(const def of INDICATOR_SETTINGS[id]||[]){
    const [key,,base,min,max]=def, val=Number(p[key]);
    p[key]=Number.isFinite(val)?Math.min(max,Math.max(min,val)):base;
    if(!['deviation','minGap','threshold','ratio'].includes(key))p[key]=Math.round(p[key]);
  }
  if(EXTERNAL_RULES.includes(id))return externalSignals(id,candles,p);
  if(id==='bos')return {markers:structure(candles,p.pivot)};
  if(id==='fvg')return {markers:gaps(candles,p.minGap)};
  if(id==='sweep')return {markers:pivotSweeps(candles,p.pivot)};
  if(id==='displacement')return {markers:displacements(candles,p.length,p.threshold)};
  if(id==='confluence'){
    const sweeps=pivotSweeps(candles,p.pivot),disp=displacements(candles,p.length,p.threshold);
    const fvg=gaps(candles);
    return {markers:disp.filter(d=>sweeps.some(s=>s.position===d.position &&
      d.time-s.time>0 && d.time-s.time<=p.window*(candles[1]?.time-candles[0]?.time)/1000) &&
      fvg.some(f=>f.time===d.time&&f.position===d.position))
      .map(d=>({...d,text:'Sweep+Disp+FVG'}))};
  }

  const close=candles.map(c=>c.close);
  const changes=()=>close.map((value,i)=>i===0?null:value-close[i-1]);
  const limits=()=>rolling(candles.map(c=>c.high),p.length,(highs,i)=>[
    Math.max(...highs),Math.min(...candles.slice(i+1-p.length,i+1).map(c=>c.low)),
  ]);
  const series=(label,values,color='#7cbbff',kind='line')=>({label,color,kind,points:values.flatMap((value,i)=>
    Number.isFinite(value)?[{time:candles[i].time/1000,value}]:[])});
  if(Object.hasOwn(studies,id))return {series:[series(studies[id].name,studyValues(id,candles,p.length,p))]};
  switch(id){
    case 'sma':return {series:[series('SMA '+p.length,rolling(close,p.length,mean))]};
    case 'ema':return {series:[series('EMA '+p.length,ema(close,p.length),'#f5ba67')]};
    case 'bands':{
      const average=rolling(close,p.length,mean);
      const deviation=rolling(close,p.length,(values,i)=>Math.sqrt(mean(values.map(x=>(x-average[i])**2))));
      return {series:[series('BB upper',average.map((v,i)=>v===null?null:v+p.deviation*deviation[i]),'#9a9bf5'),
        series('BB basis',average,'#7577bd'),
        series('BB lower',average.map((v,i)=>v===null?null:v-p.deviation*deviation[i]),'#9a9bf5')]};
    }
    case 'donchian':{
      const bounds=limits();
      return {series:[series('Donchian high',bounds.map(v=>v?.[0]),'#74c7b6'),
        series('Donchian low',bounds.map(v=>v?.[1]),'#74c7b6')]};
    }
    case 'vwma':return {series:[series('VWMA '+p.length,rolling(close,p.length,(values,i)=>{
      const volumes=candles.slice(i+1-p.length,i+1).map(c=>c.volume);
      const volume=mean(volumes);
      return volume?mean(values.map((value,j)=>value*volumes[j]))/volume:null;
    }),'#e3a4eb')]};
    case 'rsi':{
      const delta=changes();
      const gain=wilder(delta.map(v=>v===null?null:Math.max(v,0)),p.length);
      const loss=wilder(delta.map(v=>v===null?null:Math.max(-v,0)),p.length);
      return {series:[series('RSI '+p.length,gain.map((g,i)=>g===null?null:
        loss[i]===0?(g===0?50:100):100-100/(1+g/loss[i])))]};
    }
    case 'atr':return {series:[series('ATR '+p.length,wilder(range(candles),p.length))]};
    case 'macd':{
      const fast=ema(close,p.fast),slow=ema(close,p.slow);
      const macd=slow.map((v,i)=>v===null?null:fast[i]-v);
      const signal=ema(macd,p.signal);
      return {series:[series('MACD',macd),series('Signal',signal,'#f5ba67'),
        series('Histogram',signal.map((v,i)=>v===null?null:macd[i]-v),'#508988','histogram')]};
    }
    case 'adx':{
      const tr=wilder(range(candles),p.length);
      const movement=candles.map((c,i)=>{
        if(i===0)return [null,null];
        const up=c.high-candles[i-1].high,down=candles[i-1].low-c.low;
        return [up>Math.max(0,down)?up:0,down>Math.max(0,up)?down:0];
      });
      const plus=wilder(movement.map(v=>v[0]),p.length);
      const minus=wilder(movement.map(v=>v[1]),p.length);
      const positive=tr.map((value,i)=>value===null?null:value?100*plus[i]/value:0);
      const negative=tr.map((value,i)=>value===null?null:value?100*minus[i]/value:0);
      const dx=positive.map((value,i)=>value===null?null:value+negative[i]?
        100*Math.abs(value-negative[i])/(value+negative[i]):0);
      return {series:[series('ADX',wilder(dx,p.length)),series('+DI',positive,'#4fd3ac'),series('-DI',negative,'#f59186')]};
    }
    case 'obv':{
      let total=0;
      return {series:[series('OBV',changes().map((change,i)=>{
        if(change!==null)total+=Math.sign(change)*candles[i].volume;
        return total;
      }))]};
    }
    case 'stochastic':{
      const k=rolling(close,p.length,(values,i)=>{
        const window=candles.slice(i+1-p.length,i+1);
        const high=Math.max(...window.map(c=>c.high)),low=Math.min(...window.map(c=>c.low));
        return high===low?50:100*(values.at(-1)-low)/(high-low);
      });
      return {series:[series('%K',k),series('%D',rolling(k,p.smooth,mean),'#f5ba67')]};
    }
    default:return {series:[]};
  }
}

// Prefer exact IDs and word prefixes over incidental matches inside words.
export function searchStudies(rows,query,enabled=[]){
  const term=query.toLowerCase().trim();
  const rank=([id,label,kind,category])=>{
    if(!term)return 0;
    if(id.toLowerCase()===term)return 4;
    const name=label.toLowerCase();
    if(name.startsWith(term))return 3;
    if(name.includes(' '+term))return 2;
    return [id,label,kind,category].join(' ').toLowerCase().includes(term)?1:-1;
  };
  return rows.filter(row=>rank(row)>=0).sort((a,b)=>rank(b)-rank(a)||
    Number(enabled.includes(b[0]))-Number(enabled.includes(a[0])));
}
