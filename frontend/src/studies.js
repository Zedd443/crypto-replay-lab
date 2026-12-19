// Each estimator receives exactly n observations plus the preceding close.
// Percent returns are log returns unless explicitly noted. Zero denominators
// are missing, not neutral signals. No estimator has access to a suffix.
const {abs,log,sqrt,min,max,sign,PI,cos,sin}=Math;
const sum=a=>a.reduce((s,x)=>s+x,0),avg=a=>sum(a)/a.length;
const sq=x=>x*x, energy=a=>sum(a.map(sq)),last=a=>a.at(-1);
const diff=a=>a.slice(1).map((x,i)=>x-a[i]);
const center=a=>{const m=avg(a);return a.map(x=>x-m)};
const variance=a=>energy(center(a))/a.length,sd=a=>sqrt(variance(a));
const dot=(a,b)=>sum(a.map((x,i)=>x*b[i]));
const cov=(a,b)=>dot(center(a),center(b))/a.length;
const corr=(a,b)=>cov(a,b)/(sd(a)*sd(b));
const lag=a=>corr(a.slice(1),a.slice(0,-1));
const quantile=(a,p=.5)=>{
 const b=[...a].sort((x,y)=>x-y),i=(b.length-1)*p,j=Math.floor(i);
 return b[j]+(i-j)*((b[j+1]??b[j])-b[j]);
};
const slope=(x,y)=>cov(x,y)/variance(x);
const fit=(x,y)=>{const b=slope(x,y),a=avg(y)-b*avg(x);return x.map(i=>a+b*i)};
const residual=(x,y)=>fit(x,y).map((v,i)=>y[i]-v);
const entropy=counts=>{
 const total=sum(counts);
 return -sum(counts.filter(x=>x>0).map(x=>x/total*log(x/total)));
};
const runs=a=>1+diff(a.map(sign)).filter(Boolean).length;
function drawdowns(c){
 let peak=c[0];return c.map(x=>{peak=max(peak,x);return 100*(1-x/peak)});
}
// The same finite set of angles is reused across all sliding windows.
const bases=new Map();
function spectrum(c){
 const a=center(c),n=c.length;
 if(!bases.has(n)){
   bases.set(n,Array.from({length:Math.floor(n/2)},(_,k)=>{
     const w=2*PI*(k+1)/n;
     return [Float64Array.from(a,(_,i)=>cos(w*i)),Float64Array.from(a,(_,i)=>sin(w*i))];
   }));
 }
 return bases.get(n).map(([co,si],k)=>{
   let re=0,imag=0;
   for(let i=0;i<n;i++){re+=a[i]*co[i];imag+=a[i]*si[i]}
   const im=-imag;
   return {period:n/(k+1),power:re*re+im*im,phase:Math.atan2(im,re)};
 });
}
function windowData(rows){
 const prev=rows[0].close,b=rows.slice(1),n=b.length,m=Math.floor(n/2);
 const c=b.map(x=>x.close),h=b.map(x=>x.high),l=b.map(x=>x.low),v=b.map(x=>x.volume);
 const x=c.map((_,i)=>i),d=diff([prev,...c]),r=c.map((z,i)=>log(z/rows[i].close));
 const width=diffRange(b),tr=b.map((z,i)=>max(z.high,rows[i].close)-min(z.low,rows[i].close));
 const tp=b.map(z=>(z.high+z.low+z.close)/3);
 return {b,n,m,x,c,h,l,v,r,d,tr,width,tp,prev,p:last(c),bar:last(b)};
}
const diffRange=b=>b.map(z=>z.high-z.low);
const rs=z=>log(z.high/z.close)*log(z.high/z.open)+log(z.low/z.close)*log(z.low/z.open);
const bipower=r=>PI/2*dot(r.slice(1).map(abs),r.slice(0,-1).map(abs));
const extremes=a=>max(...a)-min(...a);
const path=a=>sum(a.map(abs));
const weighted=(a,w)=>dot(a,w)/sum(w);
const medianSlope=c=>quantile(c.flatMap((a,i)=>c.slice(i+1).map((b,j)=>(b-a)/(j+1))));
const profile=({tp,v,h,l})=>{
 const bottom=min(...l),step=(max(...h)-bottom)/12,weights=Array(12).fill(0);
 if(step)tp.forEach((p,i)=>weights[min(11,Math.floor((p-bottom)/step))]+=v[i]);
 return {weights,bottom,step};
};
const grouped={};
function batch(category,entries){
 if(entries.length!==10)throw Error(category);
 for(const [id,name,calculate,pane='pane',ref='experimental'] of entries){
   if(grouped[id])throw Error('Duplicate study '+id);
   grouped[id]={id,name,category,calculate,pane,ref,minBars:21,inputs:'OHLCV',length:20};
 }
}
batch('Trend',[
 ['theil','Theil–Sen fitted close',({c,x,p})=>{const b=medianSlope(c);return quantile(c.map((z,i)=>z-b*i))+b*last(x)},'overlay'],
 ['ols','Linear regression endpoint',({x,c})=>last(fit(x,c)),'overlay','TA'],
 ['kama','Finite Kaufman adaptive average',({c,d,p,prev})=>{
   const alpha=sq(2/31+(2/3-2/31)*(path(d)?abs(p-prev)/path(d):0));
   return c.reduce((a,z)=>a+alpha*(z-a),prev);
 },'overlay','QC'],
 ['kalman','Local level Kalman',({c,prev},{ratio=.05}={})=>{
   let uncertainty=1;
   return c.reduce((a,z)=>{const k=(uncertainty+ratio)/(uncertainty+1+ratio);uncertainty=k;return a+k*(z-a)},prev);
 },'overlay'],
 ['holt','Holt one-step forecast',({c,prev})=>{
   let a=prev,b=0;for(const y of c){const old=a;a=.35*y+.65*(a+b);b=.2*(a-old)+.8*b}return a+b;
 },'overlay'],
 ['frama','Fractal adaptive filter',({c,h,l,n,m,prev})=>{
   const span=(i,j)=>max(...h.slice(i,j))-min(...l.slice(i,j));
   const dim=log((span(0,m)/m+span(m,n)/(n-m))/(span(0,n)/n))/Math.LN2;
   const alpha=Number.isFinite(dim)?min(1,max(.01,Math.exp(-4.6*(dim-1)))):1;
   return c.reduce((a,z)=>a+alpha*(z-a),prev);
 },'overlay','FR'],
 ['super','Two-pole super smoother',({c,n,prev})=>{
   const a=Math.exp(-Math.SQRT2*PI/n),b=2*a*cos(Math.SQRT2*PI/n);
   let y=prev,z=prev;c.forEach((v,i)=>{[y,z]=[(1-b+a*a)*(v+(c[i-1]??prev))/2+b*y-a*a*z,y]});return y;
 },'overlay'],
 ['aroon','Aroon oscillator',({h,l,n})=>100*(h.lastIndexOf(max(...h))-l.lastIndexOf(min(...l)))/n,'pane','TA'],
 ['vortex','Vortex directional balance',({h,l,tr})=>
   100*sum(h.slice(1).map((a,i)=>abs(a-l[i])-abs(l[i+1]-h[i])))/sum(tr.slice(1))],
 ['sar','Parabolic stop and reverse · window seed',({h,l,c,n})=>{
   let up=c[1]>=c[0],s=up?l[0]:h[0],e=up?h[1]:l[1],a=.02;
   for(let i=2;i<n;i++){
     s+=a*(e-s);s=up?min(s,l[i-1],l[i-2]):max(s,h[i-1],h[i-2]);
     if(up?l[i]<s:h[i]>s){s=e;up=!up;e=up?h[i]:l[i];a=.02}
     else if(up?h[i]>e:l[i]<e){e=up?h[i]:l[i];a=min(.2,a+.02)}
   }return s;
 },'overlay','TA']
]);
batch('Momentum',[
 ['roc','Rate of change %',({p,prev})=>100*(p/prev-1),'pane','TA'],
 ['efficiency','Kaufman path efficiency',({d})=>abs(sum(d))/path(d)],
 ['accel','Return acceleration',({r,m})=>100*(avg(r.slice(m))-avg(r.slice(0,m)))],
 ['fisher','Fisher midrange transform',({h,l,bar})=>Math.atanh(max(-.999,min(.999,(bar.high+bar.low-2*min(...l))/(max(...h)-min(...l))-1)))],
 ['tsi','True strength index · finite double EMA',({d,n,m})=>{
   const smooth=a=>{let s=0,t=0;for(const z of a){s+=2*(z-s)/(n+1);t+=2*(s-t)/(m+1)}return t};
   return 100*smooth(d)/smooth(d.map(abs));
 }],
 ['cci','Commodity channel index',({tp})=>(last(tp)-avg(tp))/(.015*avg(center(tp).map(abs))),'pane','TA'],
 ['bop','Balance of power',({b})=>avg(b.map(z=>(z.close-z.open)/(z.high-z.low))),'pane','TA'],
 ['cog','Center of gravity oscillator',({x,c,n})=>n/2-weighted(x.map(i=>n-i),c)],
 ['coppock','Coppock curve · dual lag',({c,n,m})=>{
    const a=c.slice(-m).map((z,i)=>100*(z/c[i]+z/c[i+Math.floor(m/2)]-2));
    return weighted(a,a.map((_,i)=>i+1));
 }],
 ['ranktrend','Kendall trend concordance',({c,n})=>2*sum(c.map((z,i)=>sum(c.slice(i+1).map(a=>sign(a-z)))))/(n*(n-1))]
]);
batch('Volatility',[
 ['parkinson','Parkinson range σ %',({b})=>100*sqrt(avg(b.map(z=>sq(log(z.high/z.low))))/(4*Math.LN2)),'pane','P'],
 ['gk','Garman–Klass σ %',({b})=>100*sqrt(avg(b.map(z=>.5*sq(log(z.high/z.low))-(2*Math.LN2-1)*sq(log(z.close/z.open))))),'pane','R'],
 ['rs','Rogers–Satchell σ %',({b})=>100*sqrt(avg(b.map(rs))),'pane','R'],
 ['yz','Yang–Zhang σ %',({b,n,c,prev})=>{
   const k=.34/(1.34+(n+1)/(n-1));
   return 100*sqrt(n/(n-1)*(variance(b.map((z,i)=>log(z.open/(c[i-1]??prev))))+k*variance(b.map(z=>log(z.close/z.open))))+(1-k)*avg(b.map(rs)));
 },'pane','R'],
 ['rv','Realized variance · bp²',({r})=>1e8*energy(r),'pane','BV'],
 ['downside','Downside semivariance · bp²',({r})=>1e8*energy(r.filter(z=>z<0))],
 ['bpv','Bipower variation · bp²',({r})=>1e8*bipower(r),'pane','BV'],
 ['jumps','Jump fraction proxy',({r})=>max(0,1-bipower(r)/energy(r)),'pane','BV'],
 ['quarticity','Realized quarticity · bp⁴',({r,n})=>1e16*n*energy(r.map(sq))/3],
 ['volvol','Volatility of block σ %',({r,m})=>100*abs(sd(r.slice(0,m))-sd(r.slice(m)))]
]);
batch('Participation',[
 ['mfi','Money flow index',({tp,v})=>{const f=diff(tp).map((d,i)=>sign(d)*tp[i+1]*v[i+1]);return 100*sum(f.filter(a=>a>0))/path(f)},'pane','TA'],
 ['cmf','Chaikin money flow',({b,v})=>weighted(b.map(z=>z.high===z.low?0:(2*z.close-z.low-z.high)/(z.high-z.low)),v)],
 ['rvol','Relative volume vs prior bars',({v})=>last(v)/avg(v.slice(0,-1))],
 ['hhi','Volume concentration HHI',({v})=>energy(v)/sq(sum(v))],
 ['pvt','Price volume trend · window',({r,v})=>dot(r.map(Math.expm1),v)],
 ['nvi','Negative volume index · rebased',({r,v})=>1000*Math.exp(sum(r.filter((_,i)=>i&&v[i]<v[i-1])))],
 ['force','Elder force · mean',({d,v,n})=>dot(d,v)/n],
 ['poc','Volume profile POC · typical price proxy',w=>{
   const {weights,bottom,step}=profile(w);
   return sum(weights)?bottom+(weights.indexOf(max(...weights))+.5)*step:NaN;
 },'overlay'],
 ['vsa','Price range and participation correlation',({width,v})=>corr(width,v)],
 ['clock','Volume clock displacement',({v,x,n})=>weighted(x,v)/(n-1)-.5]
]);
batch('Liquidity proxies',[
 ['amihud','Amihud · per million quote',({r,c,v})=>1e6*avg(r.map((z,i)=>abs(Math.expm1(z))/(v[i]*c[i]))),'pane','A'],
 ['roll','Roll implied spread',({d})=>2*sqrt(-cov(d.slice(1),d.slice(0,-1))),'pane','Roll'],
 ['cs','Corwin–Schultz spread proxy %',({h,l})=>100*avg(h.slice(1).map((z,i)=>{
    const beta=sq(log(z/l[i+1]))+sq(log(h[i]/l[i])),gamma=sq(log(max(z,h[i])/min(l[i],l[i+1]))),k=3-2*Math.SQRT2;
    return 2*Math.tanh(max(0,(sqrt(2*beta)-sqrt(beta))/k-sqrt(gamma/k))/2);
 }))],
 ['impact','Signed size impact slope',({v,r})=>slope(v.map((z,i)=>sqrt(z)*sign(r[i])),r)*10000],
 ['zero','Zero return frequency %',({r,n})=>100*r.filter(z=>!z).length/n],
 ['gap','Opening discontinuity · bp RMS',({b,c,prev})=>10000*sqrt(avg(b.map((z,i)=>sq(log(z.open/(c[i-1]??prev))))) )],
 ['eom','Ease of movement',({h,l,width,v})=>avg(diff(h.map((a,i)=>(a+l[i])/2)).map((d,i)=>d*width[i+1]/v[i+1]))],
 ['imbalance','Tick rule volume imbalance proxy',({v,d})=>weighted(d.map(sign),v)],
 ['resilience','Impact reversal slope',({r,v})=>slope(r.slice(0,-1).map((z,i)=>z*v[i]),r.slice(1))],
 ['dry','Low participation run length',({v})=>{const q=quantile(v,.25);return v.length-1-v.findLastIndex(z=>z>=q)}]
]);
batch('Price action',[
 ['wick','Wick pressure',({b,width})=>sum(b.map(z=>z.close+z.open-z.high-z.low))/sum(width)],
 ['inside','Inside bar density %',({b,h,l,n})=>100*b.slice(1).filter((z,i)=>z.high<=h[i]&&z.low>=l[i]).length/(n-1)],
 ['overlap','Range overlap Jaccard',({b,h,l})=>avg(b.slice(1).map((z,i)=>max(0,min(z.high,h[i])-max(z.low,l[i]))/(max(z.high,h[i])-min(z.low,l[i]))))],
 ['failure','Failed breakout count',({c,h,l})=>sum(c.map((z,i)=>i>=3?Number((c[i-1]>max(...h.slice(0,i-1))&&z<=max(...h.slice(0,i-1)))||(c[i-1]<min(...l.slice(0,i-1))&&z>=min(...l.slice(0,i-1)))):0))],
 ['thrust','Breakout margin · ATR',({p,h,l,tr})=>(max(0,p-max(...h.slice(0,-1)))+min(0,p-min(...l.slice(0,-1))))/avg(tr.slice(0,-1))],
 ['compression','Range compression ratio',({width,m})=>avg(width.slice(m))/avg(width.slice(0,m))],
 ['touch','Support retests · 0.25 ATR band',({l,tr})=>{
   const bound=min(...l)+.25*avg(tr);return l.filter((a,i)=>i&&a<=bound&&l[i-1]>bound).length;
 }],
 ['pivot','Confirmed swing high · two right bars',({h,n})=>{
   for(let i=n-3;i>=2;i--)if(h[i]>max(h[i-2],h[i-1],h[i+1],h[i+2]))return h[i];
   return NaN;
 },'overlay'],
 ['gapfill','Opening gaps filled %',({b,c,prev,n})=>100*b.filter((z,i)=>{
   const a=c[i-1]??prev;return a!==z.open&&a<=z.high&&a>=z.low;
 }).length/n],
 ['engulf','Body engulfing balance',({b})=>sum(b.slice(1).map((z,i)=>{
   const a=b[i];return sign(z.close-z.open)!==sign(a.close-a.open)&&max(z.close,z.open)>=max(a.close,a.open)&&min(z.close,z.open)<=min(a.close,a.open)?sign(z.close-z.open):0;
 }))]
]);
batch('Statistics',[
 ['mad','Robust MAD z-score',({c,p})=>{const a=quantile(c);return (p-a)/(1.4826*quantile(c.map(z=>abs(z-a))))}],
 ['half','AR(1) mean reversion half-life',({c})=>{const k=slope(c.slice(0,-1),c.slice(1));return k>0&&k<1?-Math.LN2/log(k):NaN}],
 ['vr','Two-bar variance ratio',({r})=>variance(r.slice(1).map((z,i)=>z+r[i]))/(2*variance(r))],
 ['acf','Return autocorrelation lag 1',({r})=>lag(r)],
 ['dw','Durbin–Watson trend residuals',({x,c})=>{const e=residual(x,c);return energy(diff(e))/energy(e)}],
 ['tstat','Return mean t statistic · IID',({r,n})=>sqrt(n-1)*avg(r)/sd(r)],
 ['percentile','Price percentile · midrank',({c,p,n})=>100*sum(c.map(z=>z<p?1:z===p?.5:0))/n],
 ['df','Dickey–Fuller t · intercept, zero lags',({c,n})=>{
    const a=c.slice(0,-1),y=diff(c);
    return slope(a,y)*sqrt((n-3)*energy(center(a))/energy(residual(a,y)));
 }],
 ['r2','Trend R squared',({c,x})=>sq(corr(c,x))],
 ['leverage','Return vs next magnitude correlation',({r})=>corr(r.slice(0,-1),r.slice(1).map(abs))]
]);
batch('Regime',[
 ['hurst','Rescaled range Hurst proxy',({r,n})=>{
   let total=0;const walk=center(r).map(z=>total+=z);return log(extremes(walk)/sd(r))/log(n);
 }],
 ['katz','Katz fractal dimension',({c,d,n,prev})=>log(n)/(log(n)+log(max(...c.map(z=>abs(z-prev)))/path(d)))],
 ['perm','Ordinal permutation entropy',({c})=>{
   const counts={};for(let i=2;i<c.length;i++){
     const key=[i-2,i-1,i].sort((a,b)=>c[a]-c[b]).map(j=>i-j).join('');
     counts[key]=(counts[key]||0)+1;
   }return entropy(Object.values(counts))/log(6);
 }],
 ['cusum','CUSUM change magnitude',({r,n})=>{let t=0;return max(...center(r).map(z=>abs(t+=z)))/(sd(r)*sqrt(n))}],
 ['chop','Choppiness index',({tr,h,l,n})=>100*log(sum(tr)/(max(...h)-min(...l)))/log(n)],
 ['run','Directional runs',({d})=>runs(d)],
 ['dfa','Detrended fluctuation slope',({c,m})=>{
    function rms(k){let e=0,count=0;for(let i=0;i+k<=c.length;i+=k){
      const a=c.slice(i,i+k);e+=energy(residual(a.map((_,j)=>j),a));count+=k;
    }return sqrt(e/count)}
    return log(rms(m)/rms(4))/log(m/4);
 }],
 ['recurrence','Return recurrence rate',({r,n})=>{
   const threshold=.2*sd(r);return 2*sum(r.map((z,i)=>r.slice(i+1).filter(a=>abs(a-z)<=threshold).length))/(n*(n-1));
 }],
 ['transition','Up after down frequency',({r})=>{
   const next=r.slice(1).filter((z,i)=>r[i]<0);return next.filter(z=>z>0).length/next.length;
 }],
 ['arch','Volatility clustering lag 1',({r})=>lag(r.map(sq))]
]);
batch('Distribution',[
 ['skew','Return skewness',({r})=>avg(center(r).map(z=>z**3))/sd(r)**3],
 ['kurt','Excess kurtosis',({r})=>avg(center(r).map(z=>z**4))/variance(r)**2-3],
 ['tail','Tail ratio 95/5',({r})=>abs(quantile(r,.95)/quantile(r,.05))],
 ['bowley','Bowley quartile skew',({r})=>{
   const a=quantile(r,.25),b=quantile(r,.75);return (b+a-2*quantile(r))/(b-a);
 }],
 ['dd','Maximum drawdown %',({c})=>max(...drawdowns(c))],
 ['ulcer','Ulcer index',({c})=>sqrt(avg(drawdowns(c).map(sq)))],
 ['es','Historical expected shortfall 90% · loss %',({r,n})=>-100*avg([...r].sort((a,b)=>a-b).slice(0,Math.ceil(.1*n)))],
 ['wasserstein','Wasserstein shift · bp',({r,m})=>{
   const sort=a=>a.sort((a,b)=>a-b),a=sort(r.slice(0,m)),b=sort(r.slice(-m));
   return 1e4*avg(a.map((z,i)=>abs(z-b[i])));
 }],
 ['omega','Omega at zero',({r})=>sum(r.filter(z=>z>0))/-sum(r.filter(z=>z<0))],
 ['underwater','Longest underwater duration',({c})=>{let t=0;return max(...drawdowns(c).map(z=>z>0?++t:(t=0)))}]
]);
batch('Cycles',[
 ['cycle','Dominant DFT period',({c})=>{const a=spectrum(c).sort((x,y)=>y.power-x.power)[0];return a.power?a.period:NaN}],
 ['spectral','Spectral entropy',({c})=>{const p=spectrum(c).map(z=>z.power);return sum(p)?entropy(p)/log(p.length):NaN}],
 ['phase','Fundamental phase · radians',({c})=>spectrum(c)[0].phase],
 ['centroid','Spectral centroid · cycles/bar',({c})=>{const a=spectrum(c);return weighted(a.map(z=>1/z.period),a.map(z=>z.power))}],
 ['haar','Haar detail energy share',({c,m})=>sum(c.slice(0,m).map((_,i)=>sq(c[2*i]-c[2*i+1])))/(2*energy(center(c)))],
 ['cross','Mean crossing rate',({c,n})=>(runs(center(c))-1)/(n-1)],
 ['teager','Teager–Kaiser mean energy',({c})=>{const a=center(c);return avg(a.slice(1,-1).map((z,i)=>z*z-a[i]*a[i+2]))}],
 ['flux','Spectral flux',({c,m})=>{
   const mag=a=>spectrum(a).map(z=>sqrt(z.power)/m),b=mag(c.slice(-m));
   return sqrt(energy(mag(c.slice(0,m)).map((z,i)=>z-b[i])));
 }],
 ['notch','Causal four-bar notch residual',({c})=>{let y=0;for(let i=c.length%2;i<c.length;i+=2)y=c[i]+(c[i-2]??0)-.81*y;return y},'overlay'],
 ['lagpeak','Peak lag of return autocorrelation',({r,m})=>{
   const a=Array.from({length:m-1},(_,i)=>corr(r.slice(i+2),r.slice(0,-i-2)));
   return a.every(Number.isFinite)?2+a.indexOf(max(...a)):NaN;
 }]
]);
export const studies=grouped;
export function studyValues(id,bars,n,options={}){
 const study=studies[id];
 if(!study||!Number.isInteger(n)||n<10||n>100)throw RangeError('Expected a period from 10 to 100');
 let start=0,step=null;
 return bars.map((bar,i)=>{
   if(i){
     const delta=bar.time-bars[i-1].time;
     if(step===null)step=delta;
     if(delta!==step||delta<=0)start=i;
   }
   if(i-start<n||id==='pivot'&&bar.complete===false)return null;
   const result=study.calculate(windowData(bars.slice(i-n,i+1)),options);
   return Number.isFinite(result)?result:null;
 });
}
