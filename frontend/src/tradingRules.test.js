import test from 'node:test';
import assert from 'node:assert/strict';
import {SIGNALS,signalsFor} from './tradingRules.js';
import {studies} from './studies.js';
import {calculateIndicator} from './indicators.js';
import {backtestSignal} from './signalBacktest.js';

const step=60000;
function fixture(count){
 let seed=193,c=500;
 const random=()=>{seed=seed*16807%2147483647;return seed/2147483647};
 return Array.from({length:count},(_,i)=>{
   const open=c+(i%4===0?random()*3-1.5:0);
   c=open+(random()-.5)*7+Math.sin(i/23)*.85;
   return {time:(i+1)*step,open,close:c,high:Math.max(open,c)+random(),low:Math.min(open,c)-random(),
     complete:true,volume:1+random()*100};
 });
}
const bars=fixture(750);
test('each study has an explicit traceable rule with causal closed signals',()=>{
 assert.equal(SIGNALS.length,126);
 assert.equal(new Set(SIGNALS.map(s=>s.id)).size,126);
 for(const {id,url,description} of SIGNALS){
   assert.match(url,/^https:/);
   assert.match(description,/BUY/);
   assert.match(description,/SELL/);
   const events=signalsFor(id,bars,{},step);
   const before=bars.slice(0,450);
   const expected=events.filter(x=>x.time<=before.at(-1).time/1000);
   assert.deepEqual(signalsFor(id,before,{},step),expected,id);
   const partial=[...before,{...bars[450],complete:false}];
   assert.deepEqual(signalsFor(id,partial,{},step,calculateIndicator(id,partial)),expected,id);
   assert.equal(new Set(events.map(x=>x.time)).size,events.length,id);
 }
});
test('all new studies can issue decisions on synthetic closed bars',()=>{
 const rows=fixture(2500);
 const missing=Object.keys(studies).filter(id=>!signalsFor(id,rows,{},step).length);
 assert.deepEqual(missing,[]);
});
test('Kalman responds to noise ratio and matches price crossing decisions',()=>{
 const slow=calculateIndicator('kalman',bars,{ratio:.001}).series[0].points;
 const fast=calculateIndicator('kalman',bars,{ratio:1}).series[0].points;
 assert.notEqual(slow.at(-1).value,fast.at(-1).value);
 const events=signalsFor('kalman',bars,{ratio:1},step);
 assert.ok(events.length>2);
 for(const e of events){
   const i=fast.findIndex(p=>p.time===e.time);
   const gap=j=>bars[j+20].close-fast[j].value;
   assert.ok(e.text==='BUY'?gap(i-1)<=0&&gap(i)>0:gap(i-1)>=0&&gap(i)<0);
 }
});
test('a gap resets the rolling signal history',()=>{
 const later=bars.slice(310);
 assert.deepEqual(signalsFor('kalman',[...bars.slice(0,300),...later],{},step)
   .filter(x=>x.time>=later[0].time/1000),signalsFor('kalman',later,{},step));
});
const tick=(time,position='belowBar')=>({time:time*60,position});
const sample=Array.from({length:7},(_,i)=>({time:(i+1)*step,open:100+i,close:100+i,low:99+i,high:101+i,complete:true}));
test('next-open reversal is exclusive and direction filter still permits an exit',()=>{
 const events=[tick(1),tick(2),tick(3,'aboveBar'),tick(5)];
 const opts={exitMode:'opposite',feePct:.05,slippagePct:0};
 const both=backtestSignal(sample,events,opts);
 assert.equal(both.skipped,1);
 assert.equal(both.pending,1);
 assert.deepEqual(both.trades.map(t=>[t.direction,t.entry,t.exit,t.bars]),[['long',101,103,2],['short',103,105,2]]);
 const long=backtestSignal(sample,events,{...opts,side:'long'});
 assert.equal(long.trades.length,1);
 assert.equal(long.trades[0].exit,103);
 assert.ok(Math.abs(long.trades[0].netPct-100*(2-.0005*204)/101)<1e-8);
});
test('known TP settles before the holding horizon and an opening gap wins over later extremes',()=>{
 const rows=sample.slice(0,3).map(c=>({...c}));
 rows[2]={...rows[2],open:108,high:110,low:90};
 const opts={holding:20,exitMode:'tp-sl',targetPct:3,stopPct:3};
 const r=backtestSignal(rows,[tick(1)],opts);
 assert.equal(r.trades[0].exit,108);
 assert.equal(r.trades[0].reason,'gap-target');
 assert.equal(r.pending,0);
 assert.equal(backtestSignal(rows,[tick(1)],{...opts,exitMode:'bracket',holding:1}).trades[0].exit,108);
});
test('missing candles interrupt a position without a fictitious fill',()=>{
 const out=backtestSignal([sample[0],sample[1],sample[3]],[tick(1)],{holding:2,span:step});
 assert.equal(out.gaps,1);assert.equal(out.trades.length,0);
});
test('trend confirmation and slope reversal use only confirmed Kalman estimates',()=>{
 const price=signalsFor('kalman',bars,{},step);
 for(const trigger of ['aligned','slope']){
   const opts={ratio:.07,trigger};
   const all=signalsFor('kalman',bars,opts,step);
   assert.ok(all.length>0);
   assert.notDeepEqual(all,price);
   assert.deepEqual(signalsFor('kalman',bars.slice(0,400),opts,step),all.filter(m=>m.time<=400*60));
 }
});

test('source benchmarks respect prior channel highs, warm-up and signal direction',()=>{
 const sample=Array.from({length:204},(_,i)=>({time:i*step,complete:true,open:100,close:100,high:101,low:99,volume:10}));
 sample[200]={...sample[200],high:105,close:103};
 sample[201]={...sample[201],low:95,close:97};
 assert.deepEqual(signalsFor('dcTrend',sample,{},step).map(x=>[x.time,x.text]),[[12000,'BUY'],[12060,'SELL']]);
 assert.equal(signalsFor('goldenCross',sample,{},step)[0].text,'BUY');
 for(const id of ['dcTrend','goldenCross','ft001']){
   const events=signalsFor(id,bars,{},step);
   assert.ok(events.length>0,id);
   assert.deepEqual(signalsFor(id,bars.slice(0,300),{},step),events.filter(m=>m.time<=300*60));
 }
});
test('10-bar extremes enter on lows, hold repeated lows, then exit inside the range',()=>{
 const rows=[10,11,12,13,14,15,16,17,18,9,8,11,20,19].map((close,i)=>({...bars[i],close}));
 const decisions=p=>signalsFor('qpExtremes',rows,p,step).map(m=>[m.time,m.text]);
 const at=i=>rows[i].time/1000;
 assert.deepEqual(decisions({}),[[at(9),'BUY'],[at(11),'SELL'],[at(12),'BUY'],[at(13),'SELL']]);
 assert.deepEqual(decisions({control:true}),[[at(12),'BUY'],[at(13),'SELL']]);
});
test('TEMA gate filters RSI recoveries and requires actual volume',()=>{
 const rows=fixture(5000);
 const events=signalsFor('ftTema',rows,{},step);
 const control=signalsFor('ftTema',rows,{control:true},step);
 assert.ok(events.some(m=>m.text==='BUY'));
 assert.ok(events.length<control.length);
 assert.deepEqual(control.filter(m=>m.text==='SELL'),events.filter(m=>m.text==='SELL'));
 assert.deepEqual(signalsFor('ftTema',rows.map(b=>({...b,volume:0})),{},step),[]);
});
