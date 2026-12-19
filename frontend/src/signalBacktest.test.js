import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {backtestSignal,compareHoldingPeriods} from './signalBacktest.js';
const c=(time,open,high,low,close,complete=true)=>({time,open,high,low,close,volume:10,complete});
test('entry occurs after confirmed signal, not on its candle',()=>{
 const candles=[c(60000,100,105,95,100),c(120000,100,104,99,103),
 c(180000,103,108,102,107),c(240000,107,109,106,108)];
 const markers=[{time:60,position:'belowBar'}];
 const r=backtestSignal(candles,markers,{holding:2,feePct:0,slippagePct:0});
 assert.equal(r.trades.length,1);
 assert.equal(r.trades[0].entryTime,120000);
 assert.equal(r.trades[0].exitIndex,2);
 assert.equal(r.trades[0].exitTime,240000); // Close of the bar that opened at 180000.
});
test('incomplete holding periods are pending, no future-bar leakage',()=>{
 const candles=[c(60000,100,101,99,100),c(120000,100,101,99,100),
 c(180000,100,101,99,100),c(240000,100,101,99,100)];
 const markers=[{time:180,position:'belowBar'}];
 const r=backtestSignal(candles,markers,{holding:3});
 assert.equal(r.summary.count,0);assert.equal(r.pending,1);
});
test('ambiguous target+stop intrabar is stop-first',()=>{
 const candles=[c(60000,100,101,99,100),c(120000,100,104,96,100),
 c(180000,100,102,98,100)];
 const markers=[{time:60,position:'belowBar'}];
 const r=backtestSignal(candles,markers,{holding:2,stopPct:1,targetPct:1,feePct:0,slippagePct:0});
 assert.equal(r.trades[0].reason,'ambiguous-stop-first');
 assert.ok(r.trades[0].netPct<0);
});
test('visible partial candles cannot become execution candles',()=>{
 const candles=[c(60000,100,101,99,100),c(120000,100,101,99,100,false)];
 const r=backtestSignal(candles,[{time:60,position:'belowBar'}],{holding:1});
 assert.equal(r.summary.count,0);assert.equal(r.pending,1);
});
test('comparison returns all horizons without selecting a winner',()=>{
 const candles=Array.from({length:70},(_,i)=>c((i+1)*60000,100+i*.1,101+i*.1,99+i*.1,100.1+i*.1));
 const results=compareHoldingPeriods(candles,'fvg',{}, {},[1,3,10]);
 assert.deepEqual(results.map(x=>x.holding),[1,3,10]);
});
test('drawdown counts net costs in exit order, regardless of marker order',()=>{
 const bars=[100,99,101,99].map((v,i)=>c((i+1)*60000,100,102,98,v));
 const markers=[60,180,120].map(time=>({time,position:'belowBar'}));
 const {summary}=backtestSignal(bars,markers,{holding:1,feePct:.05,slippagePct:0});
 // By exit time the net results are -1.0995, +0.8995, -1.0995 pp.
 assert.ok(Math.abs(summary.maxDrawdown-1.2995)<1e-8);
});

test('open profit is marked, adverse excursion counts even before close, funding charges longs',()=>{
 const candles=[c(60000,100,101,99,100),c(120000,100,101,80,95),c(180000,95,101,90,98)];
 const r=backtestSignal(candles,[{time:60,position:'belowBar'}],{holding:5,feePct:0,slippagePct:0,funding:[{time:180000,rate:.01,price:100}]});
 assert.equal(r.trades.length,0);
 assert.ok(Math.abs(r.endNetPct+3)<1e-9);
 assert.ok(Math.abs(r.worstMAEPct-20)<1e-9);
 assert.ok(r.adverseDDPct>=19.99);
 assert.ok(Math.abs(r.equityReturnPct+3)<1e-9);
});
