import {test} from 'node:test';
import assert from 'node:assert/strict';
import {correlation,evaluate,ranks} from './evaluation.js';
import {chartRows} from './charts.js';
test('tie-aware ranks, flat missing IC and inverse correlation',()=>{
 assert.deepEqual(ranks([1,1,2]),[.5,.5,2]);
 assert.equal(correlation([1,1],[1,2]),null);
 assert.equal(correlation([1,2],[2,1]),-1);
});
test('next-open returns, fees, no overlapping labels or forming candle',()=>{
 const rows=Array.from({length:201},(_,i)=>({time:i*60000,open:100,close:i===200?9999:101,high:102,low:98,volume:1,complete:i!==200}));
 const e=evaluate(rows,'roc','parkinson',20,.05,60000);
 assert.deepEqual(e.results.map(r=>r.n),[79,26,15,7,3,1]);
 assert.ok(e.results.every(r=>Math.abs(r.base-.9)<1e-8&&r.ic===null));
 assert.equal(chartRows(rows,'Heikin Ashi')[0].close,100.25);
 assert.equal(rows[0].close,101);
});
import {duration} from './holding.js';
test('holding counts active intervals including nonstandard and long periods',()=>{
 assert.equal(duration(5,'15m'),'1h 15m');
 assert.equal(duration(5,'1h'),'5h');
 assert.equal(duration(50,'45m'),'1d 13h 30m');
});
test('optional peer never changes net outcomes or drawdown',()=>{
 const rows=Array.from({length:200},(_,i)=>({time:i*60000,open:100,close:i===122?98:101,high:103,low:97,volume:1,complete:true}));
 const alone=evaluate(rows,'roc','',20,.05,60000);
 assert.equal(alone.n,0);
 assert.deepEqual(alone.results,evaluate(rows,'roc','parkinson',20,.05,60000).results);
 const s=alone.results[0].stats.all;
 assert.ok(Math.abs(s.dd-2.1)<1e-9);
 assert.ok(Math.abs(s.total-(78*.9-2.1))<1e-8);
 assert.equal(alone.results[5].stats.upper.dd,null);
});
