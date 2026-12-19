import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backtestSignal} from './signalBacktest.js';
import {strategyOptions,executionOptions,strategyMarkers} from './strategyOptions.js';
test('chart markers reflect direction and fixed holding from backtest, not raw decisions',()=>{
 const bars=Array.from({length:6},(_,i)=>({time:i*60000,complete:true,open:100+i,close:101+i,high:103+i,low:99+i,volume:1}));
 const events=[{time:0,position:'belowBar'},{time:60,position:'aboveBar'},{time:240,position:'belowBar'}];
 const opts=executionOptions({side:'long',exitMode:'time',holding:2,feePct:.05,slippagePct:.01},60000);
 const result=backtestSignal(bars,events,opts);
 assert.equal(result.trades.length,1);
 assert.deepEqual(strategyMarkers(result,bars).map(m=>[m.time,m.text]),[[60,'LONG'],[120,'EXIT holding'],[300,'LONG']]);
 assert.equal(strategyOptions({holding:0}).holding,5);
});
