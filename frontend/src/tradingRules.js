// These are testable hypotheses. Sources describe the trigger family, not a
// replication of the local estimators, thresholds, universe or execution model.
import {INDICATORS,calculateIndicator} from './indicators.js';

const root='https://chartschool.stockcharts.com/table-of-contents/';
const ta=root+'technical-indicators-and-overlays/technical-indicators/';
const overlays=root+'technical-indicators-and-overlays/technical-overlays/';
const channel=overlays+'price-channels';
const price=root+'trading-strategies-and-models/trading-strategies/moving-average-trading-strategies/how-to-trade-price-to-moving-average-crossovers';
const meanReversion='https://quantstart.com/articles/Basics-of-Statistical-Mean-Reversion-Testing-Part-II/';
const tv='https://www.tradingview.com/support/solutions/';
export const rules={};
function add(ids,type,description,url,mode='Adaptation',cut=0){
  for(const id of ids.split(' ')){
    if(rules[id])throw Error('Repeated strategy '+id);
    rules[id]={type,description,url,mode,cut};
  }
}
const dep='https://doi.org/10.1016/j.iref.2024.05.003';
add('paperOBV','event','BUY when the fast OBV average crosses above its slow average. SELL on reverse. Fast period is one fifth of slow. Local parameter adaptation of Appendix B.6.',dep);
add('paperChannel','event','BUY or SELL when close breaks a prior narrow closing-price channel. Maximum channel width is configurable. Appendix B.5 adaptation.',dep);
add('paperBandMA','event','BUY crossing above SMA plus the percentage buffer. SELL crossing below SMA minus the buffer. Fixed-band adaptation, not the paper’s adjustable algorithm.','https://doi.org/10.1080/13504851.2024.2394211');
add('redditBB','event','BUY on close at or above upper Bollinger Band. SELL at or below lower band. Published 42/2.5 defaults. Source uses TP 3%, SL 1.5% and about 18h limit.','https://www.reddit.com/r/algotrading/comments/1lka4qh/simple_bollinger_band_breakout_strategy_75_year/');
add('redditVWAP','event','BUY/SELL on BB breakout or six consecutive closes above/below UTC VWAP with ADX 5 above threshold and RSI 5 above 55/below 45. Source uses additional exits; local variant.','https://www.reddit.com/r/algotrading/comments/1lmrjl6/updated_bollinger_band_vwap_breakout_strategy/');
add('ftTema','event','BUY when RSI 14 recovers above 30 and TEMA 9 rises below or at the 20-bar typical-price mean. SELL when RSI crosses above 70 with falling TEMA above the mean. Positive volume required.','https://github.com/freqtrade/freqtrade/blob/develop/freqtrade/templates/sample_strategy.py');
add('qpExtremes','event','BUY at a 10-bar closing high or low. SELL after the close leaves both extremes. Adapted from daily BTC research.','https://quantpedia.com/trend-following-and-mean-reversion-in-bitcoin/');
add('dcTrend','event','BUY above the previous 20 highs and EMA 200. SELL below the previous 10 lows. Signal adaptation only, without ATR sizing, trailing stop or equity circuit breaker.','https://www.reddit.com/r/algotrading/comments/1ygwqla/10k_637k_537_i_built_and_backtested_a_bitcoin/');
add('goldenCross','event','BUY on SMA 50 crossing above SMA 200. SELL on the reverse. Intraday adaptation of a daily benchmark.','https://www.reddit.com/r/algotradingcrypto/comments/1vgcrw2/i_backtested_the_golden_cross_on_7_years_of/');
add('ft001','event','BUY on EMA 20 crossing above EMA 50 with bullish Heikin Ashi close above EMA 20. SELL on EMA 50 crossing above EMA 100 with bearish HA close below EMA 20. Signal adaptation only, without original order, ROI or profit-only exits.','https://github.com/freqtrade/freqtrade-strategies/blob/main/user_data/strategies/Strategy001.py');
const cross='BUY when close crosses above the line. SELL when it crosses below.';
add('kalman','price',cross,
  'https://alphasquawk.com/kalman-filter-python-techniques-for-advanced-trading-analysis/');
add('theil ols holt frama super sma ema vwma','price',cross,price);
add('kama','price',cross,overlays+'kaufmans-adaptive-moving-average-kama');
add('sar','price',cross,overlays+'parabolic-sar');
add('poc','level','BUY above the prior POC on a fresh crossing. SELL below it. Volume is assigned to typical price.',tv+'43000502040-volume-profile-indicators-basic-concepts/','Experimental');
add('pivot','level','BUY when close breaks above the last confirmed swing high. SELL on a break back below that level.',channel,'Experimental');
const center='BUY on a cross above zero. SELL on a cross below zero.';
for(const [id,path] of Object.entries({aroon:'aroon-oscillator',vortex:'vortex-indicator',roc:'rate-of-change-roc',tsi:'true-strength-index',coppock:'coppock-curve',force:'force-index',cmf:'chaikin-money-flow-cmf',eom:'ease-of-movement-emv'}))
  add(id,'center',center+(id==='vortex'?' Zero is where positive and negative vortex movement balance.':''),ta+path);
add('bop','center',center,tv+'43000589100-balance-of-power-bop/');
add('engulf','engulf','BUY after a bullish engulfing body with positive rolling balance. SELL on the bearish mirror.',root+'chart-analysis/candlestick-charts/introduction-to-candlesticks','Experimental');
add('accel ranktrend pvt imbalance wick skew bowley','center',center,ta+'rate-of-change-roc','Experimental');
add('nvi','average','BUY when rebased NVI crosses above its 20-bar average. SELL when it crosses below.',ta+'negative-volume-index-nvi');
add('omega tail','center','BUY on a cross above parity (1). SELL on a cross below.',ta+'rate-of-change-roc','Experimental',1);
add('cci','threshold','BUY crossing above +100. SELL crossing below −100.',root+'trading-strategies-and-models/trading-strategies/cci-correction','Adaptation',100);
add('tstat','threshold','BUY crossing above +2. SELL crossing below −2. These levels are heuristic.',ta+'rate-of-change-roc','Experimental',2);
add('thrust','center','BUY when breakout margin turns positive. SELL when it turns negative.',channel);
add('fisher','turn','BUY when the transformed value turns up below zero. SELL when it turns down above zero.',tv+'43000589141-fisher-transform/');
add('cog','trigger','BUY when the oscillator crosses above its one-bar lag. SELL when it crosses below.','https://www.keenbase-trading.com/products/center-of-gravity-indicator/');
add('notch','medianTurn','BUY at an upward turn below the rolling median. SELL at a downward turn above it.',meanReversion,'Experimental');
add('mfi','return','BUY moving back above 20. SELL moving back below 80.',ta+'money-flow-index-mfi','Adaptation',20);
add('percentile','return','BUY recrossing 20 upward. SELL recrossing 80 downward.',meanReversion,'Experimental',20);
add('rsi','return','BUY moving back above 30. SELL moving back below 70.',tv+'43000645066-rsi-strategy/','Adaptation',30);
add('mad','return','BUY recovering above −2 robust standard deviations. SELL falling back below +2.',meanReversion,'Experimental',-2);
add('macd','pair','BUY when MACD crosses over its signal line. SELL on the reverse.',ta+'macd-moving-average-convergence-divergence-oscillator');
add('stochastic','pair','BUY when %K crosses above %D. SELL on the reverse.',root+'overview/john-murphys-charting-made-easy-ebook');
add('adx','di','With ADX above 25, BUY when +DI crosses above −DI. SELL on the reverse.',ta+'average-directional-index-adx');
add('bands','bands','BUY on a close back inside from below the lower band. SELL on re-entry from above the upper band.',meanReversion,'Experimental');
add('obv','obv','BUY on a fresh OBV high over 20 bars. SELL on a fresh low.',channel,'Experimental');
const breakout='BUY above the prior 20-bar high. SELL below the prior 20-bar low.';
add('donchian','channel','BUY above the previous channel high. SELL below the previous channel low.',channel);
add('chop','trend',breakout+' Require CHOP below 38.2.',tv+'43000501980-choppiness-index-chop/','Experimental');
add('rvol','volume',breakout+' Require relative volume above 1.5.','https://data.trade-ideas.com/learning-center/trading-strategies/relative-volume-trading-strategy/','Experimental');
add('efficiency','efficient','BUY when SMA 30 crosses above SMA 60 with efficiency above 0.50. SELL on the reverse cross with the same filter.','https://kaabar-sofien.medium.com/how-to-use-the-efficiency-ratio-in-trend-following-trading-558f7d14555');
add('r2','linear',breakout+' Require trend R² above 0.5.',channel,'Experimental');
add('hurst','persistent',breakout+' Require Hurst estimate above 0.5.','https://www.quantstart.com/articles/Basics-of-Statistical-Mean-Reversion-Testing/','Experimental');
add('vr','variance',breakout+' Require variance ratio above 1.',channel,'Experimental');
add('acf','positive',breakout+' Require positive return autocorrelation.',channel,'Experimental');
add('dry','resume',breakout+' Require a dry volume run ending now.',channel,'Experimental');
add('compression','coil',breakout+' The preceding range ratio must be below 0.8.',channel,'Experimental');
add('inside overlap','cluster',breakout+' Require prior compression reading above its preceding 20-value median.',channel,'Experimental');
add('parkinson gk rs yz rv bpv atr','expand',breakout+' Require rising volatility from below its prior 20-value median.',channel,'Experimental');
add('vsa clock arch cusum dfa','strong',breakout+' Require the current reading above its prior 20-value median.',channel,'Experimental');
add('downside jumps quarticity volvol hhi amihud roll cs impact zero gap leverage katz perm run kurt dd ulcer es wasserstein underwater spectral centroid haar cross teager flux','risk',
  breakout+' Require the risk or noise reading at or below its prior 20-value median.',channel,'Experimental');
add('failure touch gapfill recurrence transition','fadeHigh','With a reading above its prior 20-value median, BUY a close back above the prior 20-bar low after a sweep. SELL a failed high.',meanReversion,'Experimental');
add('half df resilience dw','fadeLow','With a reading below its prior 20-value median, BUY a close back above the prior 20-bar low after a sweep. SELL a failed high.',meanReversion,'Experimental');
add('cycle lagpeak','adaptive','Use the prior estimated period, rounded and clamped to 2–50 bars. BUY above that high, SELL below that low.',channel,'Experimental');
add('phase','phase','BUY when phase crosses −π/2 upward. SELL crossing +π/2 upward. Ignore wrap jumps.',meanReversion,'Experimental');
for(const [id,what] of Object.entries({bos:'confirmed structure break',fvg:'new three-candle gap',sweep:'wick sweep and close back inside',displacement:'ATR displacement',confluence:'sweep followed by displacement and gap'}))
  add(id,'event','BUY on a bullish '+what+'. SELL on its bearish counterpart.','https://www.tradingview.com/script/CnB3fSph-Smart-Money-Concepts-SMC-LuxAlgo/','Experimental');

export const SIGNALS=INDICATORS.map(([id,label])=>{
  if(!rules[id])throw Error('Missing rule '+id);
  return {id,label,...rules[id]};
});
const finite=Number.isFinite;
const crosses=(a,b,up=0,down=up)=>a<=up&&b>up?1:a>=down&&b<down?-1:0;
const needsMedian=new Set(['average','obv','fadeHigh','fadeLow','expand','strong','risk','medianTurn']);
function decide(rule,bars,lines,i){
  const [x,y,z]=lines,a=x[i-1],b=x[i],prev=bars[i-1].close,c=bars[i].close;
  const {type,cut}=rule;
  const values=needsMedian.has(type)?x.slice(Math.max(0,i-20),i).filter(finite):[];
  const window=values.length===20?values.sort((a,b)=>a-b):[];
  const median=window.length?(window[9]+window[10])/2:NaN;
  if(type==='level')return finite(a)?crosses(prev,c,a):0;
  if(type==='adaptive'&&!finite(a))return 0;
  if(type!=='adaptive'&&!finite(b))return 0;
  if(['price','center','threshold','return','turn','medianTurn','phase','pair','di','bands','channel'].includes(type)&&!finite(a))return 0;
  switch(type){
    case 'engulf':{
      const old=bars[i-1],now=bars[i];
      return old.close<old.open&&now.open<=old.close&&c>=old.open&&b>0?1:
        old.close>old.open&&now.open>=old.close&&c<=old.open&&b<0?-1:0;
    }
    case 'average':{
      if(!window.length)return 0;
      const mean=window.reduce((v,t)=>v+t,0)/20;
      return crosses(a-mean,b-(mean+(b-x[i-20])/20));
    }
    case 'trigger':return crosses(a-x[i-2],b-a);
    case 'efficient':{
      if(i<60||b<=.5)return 0;
      const spread=end=>bars.slice(end-60,end).reduce((v,t,k)=>v+(k<30?-t.close:t.close),0);
      return crosses(spread(i),spread(i+1));
    }
    case 'price':return crosses(prev-a,c-b);
    case 'slope':return crosses(a-x[i-2],b-a);
    case 'aligned':{
      if(!finite(x[i-2])||!finite(a))return 0;
      return c>b&&b>a&&!(prev>a&&a>x[i-2])?1:c<b&&b<a&&!(prev<a&&a<x[i-2])?-1:0;
    }
    case 'center':return crosses(a,b,cut);
    case 'threshold':return crosses(a,b,cut,-cut);
    case 'return':return crosses(a,b,cut,cut<0?-cut:100-cut);
    case 'turn':case 'medianTurn':{
      const mid=type==='medianTurn'?median:0;
      return x[i-2]>=a&&b>a&&a<mid?1:x[i-2]<=a&&b<a&&a>mid?-1:0;
    }
    case 'phase':return b>a&&b-a<Math.PI?(a<=-Math.PI/2&&b>-Math.PI/2?1:a<=Math.PI/2&&b>Math.PI/2?-1:0):0;
    case 'pair':return crosses(a-y[i-1],b-y[i]);
    case 'di':return b>25?crosses(y[i-1]-z[i-1],y[i]-z[i]):0;
    case 'bands':return c>=z[i]&&c<=b?(prev<z[i-1]?1:prev>a?-1:0):0;
    case 'channel':return c>a?1:c<y[i-1]?-1:0;
    case 'obv':return window.length===20?(b>window[19]?1:b<window[0]?-1:0):0;
  }
  const length=type==='adaptive'?Math.max(2,Math.min(50,Math.round(a))):20;
  if(i<length)return 0;
  const prior=bars.slice(i-length,i),hi=Math.max(...prior.map(r=>r.high)),lo=Math.min(...prior.map(r=>r.low));
  if(type==='fadeHigh'||type==='fadeLow'){
    if(!(type==='fadeHigh'?b>median:b<median))return 0;
    return Number(bars[i].low<lo&&c>lo)-Number(bars[i].high>hi&&c<hi);
  }
  if(c<=hi&&c>=lo)return 0;
  let pass=false;
  switch(type){
    case 'trend':pass=b<38.2;break;
    case 'volume':pass=b>1.5;break;
    case 'linear':case 'persistent':pass=b>.5;break;
    case 'variance':pass=b>1;break;
    case 'positive':pass=b>0;break;
    case 'resume':pass=a>0&&b===0;break;
    case 'coil':pass=a<.8;break;
    case 'cluster':{
      const w=x.slice(Math.max(0,i-21),i-1).filter(finite).sort((a,b)=>a-b);
      pass=w.length===20&&a>(w[9]+w[10])/2;break;
    }
    case 'expand':pass=a<median&&b>a;break;
    case 'strong':pass=b>median;break;
    case 'risk':pass=b<=median;break;
    case 'adaptive':pass=true;break;
  }
  return pass?(c>hi?1:-1):0;
}

export function ruleFor(id,settings){
  const base=rules[id];
  if(id==='kalman'&&settings?.trigger==='aligned')return {...base,type:'aligned',
    description:'BUY at the first close above a rising filter. SELL at the first close below a falling filter.'};
  if(id==='kalman'&&settings?.trigger==='slope')return {...base,type:'slope',mode:'Experimental',
    description:'BUY when the filter slope turns positive. SELL when it turns negative.'};
  return base;
}
export const kalmanModes={price:'Price crossover',aligned:'Trend confirmation',slope:'Slope reversal'};

// Keep price series and decisions separate. The last incomplete bar can never fire.
export function signalsFor(id,bars,settings={},span,output){
  const rule=ruleFor(id,settings);
  if(!rule)return [];
  const step=span||bars[1]?.time-bars[0]?.time;
  const markers=[];
  function segment(rows){
    if(!rows.length)return;
    const reuse=output&&rows[0]===bars[0]&&
      (rows.length===bars.length||rows.length===bars.length-1&&!bars.at(-1).complete);
    const data=reuse?output:calculateIndicator(id,rows,settings);
    const lines=(data.series||[]).map(line=>{
      const values=new Map(line.points.map(p=>[p.time*1000,p.value]));
      return rows.map(row=>values.get(row.time));
    });
    const events=new Map();
    for(const m of data.markers||[]){
      const dir=m.position==='belowBar'?1:-1;
      events.set(m.time,events.has(m.time)&&events.get(m.time)!==dir?0:dir);
    }
    for(let i=1;i<rows.length;i++){
      const time=rows[i].time/1000;
      const dir=rule.type==='event'?events.get(time):decide(rule,rows,lines,i);
      if(dir)markers.push({time,position:dir>0?'belowBar':'aboveBar',shape:dir>0?'arrowUp':'arrowDown',
        text:dir>0?'BUY':'SELL',color:dir>0?'#18b998':'#e7657f'});
    }
  }
  let start=0;
  for(let i=0;i<bars.length;i++){
    if(!bars[i].complete||i>start&&bars[i].time-bars[i-1].time!==step){
      segment(bars.slice(start,i));start=i+Number(!bars[i].complete);
    }
  }
  segment(bars.slice(start));
  return markers;
}
