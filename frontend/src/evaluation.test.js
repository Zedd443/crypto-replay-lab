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
 const e=evaluate(rows,'roc','parkinson',20,5,60000);
 assert.deepEqual(e.results.map(r=>r.n),[79,26,15,7,3,1]);
 assert.ok(e.results.every(r=>Math.abs(r.base-.9)<1e-8&&r.ic===null));
 assert.equal(chartRows(rows,'Heikin Ashi')[0].close,100.25);
 assert.equal(rows[0].close,101);
});
