import test from 'node:test';
import assert from 'node:assert/strict';
import {makeOrder,advance,exit,consume} from './paper.js';
const order=(args={})=>makeOrder({side:'long',type:'market',sl:1,tp:2,quantity:2,bps:5,slip:0,trail:0,...args},100,10);
const bar={time:11,open:100,low:98,high:103};
test('ignore pre-entry ranges, mark ties and use open on gaps',()=>{
 const p=order();
 assert.equal(advance(p,{...bar,time:10})[0],p);
 const [q]=advance(p,bar);assert.equal(q.exit_price,99);assert.equal(q.ambiguous,true);
 assert.equal(advance(p,{...bar,open:98})[0].exit_price,98);
 assert.equal(advance(order({side:'short'}),bar)[0].exit_price,101);
});
test('pending fills do not inherit pre-entry highs',()=>{
 const limit=order({type:'limit',trigger:99});
 const [p]=advance(limit,bar);
 assert.equal(p.entry_price,99);assert.equal(p.status,'open');
 assert.equal(advance(p,bar)[0],p);
 assert.equal(advance(order({type:'stop',trigger:102}),{...bar,open:103})[0].entry_price,103);
 assert.throws(()=>order({type:'limit',trigger:102}));
});
test('partials reconcile quantity, gross and costs, trailing changes apply next bar',()=>{
 const p=order({trail:1,split:true});
 const [a,b]=consume([p],[{time:11,open:100,low:99.5,high:101}]);
 assert.equal(a.quantity+b.quantity,2);assert.equal(b.stop_loss,99.99);
 const [c]=exit(b,102,12,'manual');assert.equal(a.gross+c.gross,3);
 assert.ok(Math.abs(a.pnl+c.pnl-2.7985)<1e-9);
});
