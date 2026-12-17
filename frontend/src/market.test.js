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
