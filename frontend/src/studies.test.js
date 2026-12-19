import {studies,studyValues} from './studies.js';
const sample=[10,11,9,12,10,11,9,10,12,11,10].map((close,i)=>({
 time:i*60000,open:10,high:close+2,low:close-2,close,volume:i+1,complete:true
}));
import test from 'node:test';
import assert from 'node:assert/strict';
import {INDICATORS,calculateIndicator} from './indicators.js';
const data=Array.from({length:180},(_,i)=>{
 const close=100+Math.sin(i*.52)*4+Math.cos(i*2.9)*3+i%3;
 return {time:60000*i,open:close-.5,close,high:close+1+i%4,low:close-1,volume:i%7+1,complete:true};
});
// Frozen regression vector for the explicit 10-bar zigzag above. Not evidence
// of external replication. Null marks a mathematically undefined estimate.
const reference=[
 [10.5,10.5818181818,10.0204518368,10.5100923262,10.687889551,10.048193178,10.7312648374,20,-200/37,7.2772],
 [0,0,-3.812407192,-.1438410362,2.3252933577,-37.037037037,.125,-.4857142857,5.983164983,1/45],
 [23.520837074,26.872920768,27.663691747,28.023055538,27570464.01,13043361.62,36178330.652,0,424352504919008,4.477633933],
 [45.619335347,0,11/6,505/4225,.337373737,1000,-.5,10.208333333,null,.141025641],
 [3078.31562377,2.8974232912,6.654500492,565.71137816,0,1076.73612267,-.124178291,-7/65,-.074735523,0],
 [-.125,0,.430687831,0,0,1,4,14,60,2],
 [-1/1.4826,null,.367975631,-.656236993,2.772853535,0,35,-4.105100712,.002597403,.060485858],
 [.238690761,10.318851159,.967132018,.347228995,76.76858167,8,-.45181083,7/45,.75,.074802103],
 [.197120396,-1.32521187,1.19733397,-.250627988,25,13.884526404,100*Math.log(11/9),769.48757059,1,4],
 [2,.817439249,.3*Math.PI,.376110978,17/21,7/9,1.3125,.713680624,11.59229631,4]
].flat();
test('registry has distinct IDs beyond the existing sixteen',()=>{
 assert.equal(new Set(INDICATORS.map(x=>x[0])).size,119);
 assert.equal(Object.keys(studies).length,100);
});
for(const [index,id] of Object.keys(studies).entries())test(studies[id].category+' / '+id,()=>{
 const actual=studyValues(id,sample,10).at(-1),expected=reference[index];
 if(expected===null)assert.equal(actual,null);
 else assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<1e-7*Math.max(1,Math.abs(expected)),String(actual));
 const values=studyValues(id,data,20);
 assert.ok(values.some(Number.isFinite),id);
 assert.ok(values.slice(0,20).every(z=>z===null));
 for(const n of [1,19,21,51,103,180,54])assert.deepEqual(studyValues(id,data.slice(0,n),20),values.slice(0,n));
 for(const n of [0,10.5,101,Infinity,NaN])assert.throws(()=>studyValues(id,data,n),RangeError);
 const gap=data.filter((_,i)=>i!==50);
 assert.ok(studyValues(id,gap,20).slice(50,70).every(z=>z===null));
 for(const rows of [data.map(x=>({...x,volume:0})),data.map(x=>({...x,open:1,high:1,low:1,close:1}))]){
    assert.ok(studyValues(id,rows,20).every(z=>z===null||Number.isFinite(z)));
 }
 const changed=data.map((b,i)=>i===179?{...b,close:b.low,volume:b.volume+55}:b);
 const read=bars=>calculateIndicator(id,bars).series[0].points;
 assert.deepEqual(read(changed).filter(p=>p.time<10740),read(data.slice(0,-1)));
});
