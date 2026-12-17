import {test} from 'node:test';
import assert from 'node:assert/strict';
import {merge,parseBar} from './market.js';
import {calculateIndicator} from './indicators.js';
test('forming volume is replaced, close immutable, gap rejected',()=>{
 const bar=parseBar([60000,1,3,1,2,4,119999],'1m',false);
 const updated=merge([bar],{...bar,volume:6,complete:true},'1m');
 assert.equal(updated.length,1);assert.equal(updated[0].volume,6);
 assert.equal(merge(updated,bar,'1m'),updated);
 assert.throws(()=>merge(updated,{...bar,time:180000},'1m'));
 assert.throws(()=>parseBar([60000,1,2,1,3,4,119999],'1m'));
});
test('VWMA matches selected price and volume windows',()=>{
 const bars=Array.from({length:30},(_,i)=>({time:i*60000,close:i,volume:i+1}));
 assert.equal(calculateIndicator('vwma',bars,{length:2}).series[0].points.at(-1).value,(28*29+29*30)/59);
});
import {aggregateClosed,check} from './conditions.js';
test('higher timeframe excludes partial buckets and gaps and triggers once on crossing',()=>{
 const bars=Array.from({length:21},(_,i)=>({time:60000*i,open:10,high:12,low:9,close:i===20?12:10,volume:2,complete:true}));
 assert.equal(aggregateClosed(bars,'1m','10m').length,2);
 assert.equal(aggregateClosed(bars.slice(1),'1m','10m').length,1);
 assert.throws(()=>aggregateClosed(bars,'15m','7m'));
 assert.ok(check({direction:'cross above',level:11},bars,'1m'));
 assert.ok(!check({direction:'above',level:11},[...bars.slice(0,-1),{...bars.at(-1),complete:false}],'1m'));
});
import {combineBars} from './conditions.js';
test('seven-minute live aggregation uses observed volume, including forming updates',()=>{
 const bars=Array.from({length:11},(_,i)=>({time:i*60000,open:11,high:12,low:9,close:10,volume:4,complete:i!==10}));
 const rows=combineBars(bars,'1m','7m');
 assert.deepEqual(rows.map(b=>[b.time,b.volume,b.complete]),[[0,28,true],[420000,16,false]]);
 assert.equal(combineBars(bars.slice(1,6),'1m','7m').length,0);
});
