import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePresets} from './optimizerPresets.js';
import {INDICATORS,DEFAULT_INDICATOR_OPTIONS} from './indicators.js';

const base={kind:'Optimizer',passed:false,pair:'BTCUSDT',indicator:'macd',start:'2025-01-01',through:'2025-12-31',
 minutes:60,side:'both',holding:5,exitMode:'time',parameters:{},feePct:.05,slippagePct:.01,n:1,net_pp:1,stress_pp:.88};
const read=changes=>parsePresets(JSON.stringify({version:1,candidates:[{...base,...changes}]}))[0];
test('all registry defaults can be imported, including daily comparisons',()=>{
 for(const [indicator] of INDICATORS){
   const row=read({indicator,parameters:DEFAULT_INDICATOR_OPTIONS[indicator]||{},minutes:1440});
   assert.equal(row.tf,'1d');
   assert.match(row.label,/diagnostic/);
 }
});
test('reject invalid presets rather than accidentally loading different settings',()=>{
 for(const bad of [{parameters:{fast:26,slow:12}},{parameters:{control:true}},{minutes:13},{pair:'foo'},{through:'2025-02-29'},
  {n:-1},{feePct:-1},{slippagePct:null},{side:'unknown'},{holding:0},{indicator:'missing'},{net_pp:'1'}])
  assert.throws(()=>read(bad),/Invalid preset/);
 assert.throws(()=>parsePresets('{"version":1,"candidates":[]}'),/No candidates/);
});
