// Rebuild with node scripts/catalog.mjs. A screening rubric, not trading scores.
import {studies,studyValues} from '../frontend/src/studies.js';
import {ranks,correlation} from '../frontend/src/evaluation.js';
import {writeFileSync} from 'node:fs';
const deferred=[
 ['Trend','additional filter complexity','Hull average|McGinley dynamic|VIDYA|Jurik approximation|Hodrick Prescott endpoint|LOESS endpoint|Savitzky Golay endpoint|Gaussian process regression|Bayesian structural trend|Recursive least squares with forgetting|Total least squares line|Huber regression|RANSAC line|Isotonic regression|Variable acceleration alpha beta gamma filter'],
 ['Momentum','overlapping directional hypotheses','Ultimate oscillator|Know Sure Thing|Pring special K|Relative vigor index|TRIX|Schaff trend cycle|DeMarker|Connors RSI composite|Chande forecast oscillator|Moving average ribbon breadth|Pretty good oscillator|Klinger oscillator|Trend intensity index|Cumulative swing index|Balance of market thrust'],
 ['Risk','fitted model or extra calibration','GARCH|EGARCH leverage|Heterogeneous autoregressive RV|Realized kernel|Two scale realized volatility|Median realized variance|MinRV|Threshold variation|Rogers Satchell overnight decomposition|Range volatility cones|Extreme value Hill index|Generalized Pareto tail|Cornish Fisher VaR|Conditional drawdown at risk|Volatility risk premium'],
 ['Participation','additional trade or time semantics','Session volume seasonality|Positive volume index|Volume synchronized probability of informed trading|Market facilitation index|Volume weighted skew|Volume at opening auction|Auction imbalance|Trade size Gini|Large trade intensity|Net trade count|Volume duration|Buy initiation streak|Value area expansion|Turnover relative to float|Volume surprise regression'],
 ['Depth','requires book or trade history','Quoted spread|Microprice|Queue imbalance|Order flow imbalance|Market depth slope|Book convexity|Price gap at best quote|Weighted depth elasticity|Cancellation intensity|Quote replenishment time|Queue survival probability|Bid ask quote age|Aggressor effective spread|Realized spread|Order book entropy'],
 ['Structure','event definition needs calibration','Head and shoulders|Double bottom|Ascending triangle|Pennant|Flag continuation|Cup and handle|Three drives|Quasimodo reversal|Diamond reversal|Broadening formation|Wolfe wave|Gartley harmonics|Andrews pitchfork|Opening range retest|Island reversal'],
 ['Statistics','sample or benchmark requirements','Augmented Dickey Fuller|KPSS|Phillips Perron|Ljung Box|BDS independence|ARCH LM test|Jarque Bera|Shapiro Wilk|Anderson Darling|Engle Granger cointegration|Johansen rank|Granger causality|Distance correlation|Mutual information|Transfer entropy'],
 ['Regime','sensitive to estimation choices','Hidden Markov model|Markov switching variance|Bayesian online change point|Page Hinkley|Shiryaev Roberts|Sequential probability ratio|Lempel Ziv complexity|Sample entropy|Lyapunov exponent|Correlation dimension|Multifractal spectrum|Higuchi dimension|Poincare plot eccentricity|Recurrence determinism|Visibility graph degree'],
 ['Cycles','cost or short windows','Burg maximum entropy spectrum|Lomb Scargle|Multitaper spectrum|Hilbert quadrature|Adaptive sinewave tracker|Morlet scalogram|Empirical mode decomposition|Singular spectrum analysis|Matrix pencil frequencies|Cepstral pitch|Spectral flatness|Spectral rolloff|Instantaneous chirp rate|Bispectral coupling|Wavelet coherence'],
 ['Context','external synchronized series','Funding basis|Open interest impulse|Spot futures lead lag|Term structure curvature|Perpetual premium dislocation|Liquidation intensity|Options variance skew|Gamma exposure|Put call open interest ratio|Stablecoin supply growth|Exchange net inflow|Miner revenue multiple|Realized capitalization ratio|Active address divergence|Network fee pressure']
];
const bars=Array.from({length:280},(_,i)=>{
 const close=100+6*Math.sin(i*.25)+Math.sin(i*9)+(i>145?(i-145)*.2:0);
 return {time:i*60000,open:close+Math.cos(i),close,high:close+1+i%3,low:close-1-i%2,volume:1+i%11,complete:true};
});
const list=Object.values(studies),series=list.map(s=>studyValues(s.id,bars,20));
function similarity(i,j){
 const result=[];
 for(const start of [0,50,100,150]){
  const pairs=[];
  for(let k=start;k<start+120;k++)if(series[i][k]!=null&&series[j][k]!=null)pairs.push([series[i][k],series[j][k]]);
  if(pairs.length<60)continue;
  const a=ranks(pairs.map(p=>p[0])),b=ranks(pairs.map(p=>p[1])),t=.8*a.length;
  const rho=correlation(a,b);
  if(rho==null)continue;
  const overlap=a.filter((v,q)=>v>=t&&b[q]>=t).length/a.filter((v,q)=>v>=t||b[q]>=t).length;
  result.push([Math.abs(rho),overlap||0]);
 }
 if(!result.length)return null;
 return [0,1].map(k=>result.reduce((v,p)=>v+p[k],0)/result.length);
}
const rows=[];
function add(name,category,source,score,reason,id=''){
 rows.push([score.reduce((a,b)=>a+b),id||'deferred',name,category,source,...score,reason]);
}
for(const [i,s] of list.entries()){
 let nearest=null;
 for(let j=0;j<list.length;j++)if(j!==i){
   const sim=similarity(i,j);
   if(sim&&(!nearest||sim[0]>nearest[0]))nearest=[...sim,list[j].id];
 }
 const academic=['R','P','BV','A','Roll'].includes(s.ref);
 const range=['P','R'].includes(s.ref),proxy=s.category==='Liquidity proxies',complex=['Regime','Cycles'].includes(s.category);
 const score=[academic?15:0,0,range?6:0,complex?7:proxy?9:12,nearest?Math.round(10*(1-nearest[0])):0,proxy?4:8,10,complex||['theil','ranktrend','failure'].includes(s.id)?2:4];
 add(s.name,s.category,s.ref,score,(proxy?'OHLCV proxy':complex?'Short-window sensitivity':'Visible OHLCV')+
   (nearest?' / '+nearest[2]+' mean abs rho '+nearest[0].toFixed(2)+' Jaccard '+nearest[1].toFixed(2):' / overlap unavailable'),s.id);
}
for(const [category,reason,names] of deferred){
 const extra=['Depth','Context','Participation'].includes(category);
 for(const name of names.split('|'))add(name,category,'unverified',[0,0,0,extra?10:7,0,extra?6:5,extra?0:6,extra?2:1],reason);
}
if(rows.length!==250||new Set(rows.map(r=>r[2])).size!==250)throw Error('Candidate count');
const header='Score,ID,Concept,Group,Evidence,Academic,Replication,Robustness,Interpretability,Incremental,Crypto,Feasibility,Compute,Reason';
writeFileSync(new URL('../docs/candidates.csv',import.meta.url),[header,...rows.sort((a,b)=>b[0]-a[0]).map(r=>r.map(x=>JSON.stringify(x)).join(','))].join('\n')+'\n');
