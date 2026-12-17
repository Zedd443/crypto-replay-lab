import {test,expect} from '@playwright/test';
test('REST, stream, stale lock, active alert, persisted drawings and strict isolation',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
   window.sockets=[];
   window.WebSocket=class{
     constructor(url){if(url.includes('fstream'))window.sockets.push(this)}
     close(){this.closed=true}
     send(){}
     addEventListener(){}
   };
 });
 const t=Math.floor(Date.now()/900000)*900000;
 await page.route('https://fapi.binance.com/**',r=>r.fulfill({json:Array.from({length:100},(_,i)=>{
    const start=t+(i-99)*900000;
    return [start,100,110,90,100,2,start+899999];
 })}));
 const tick=(price,complete=false)=>page.evaluate(({price,complete,t})=>{
    window.sockets.at(-1).onmessage({data:JSON.stringify({s:'BTCUSDT',E:Date.now(),k:{t,T:t+899999,i:'15m',o:100,h:110,l:90,c:price,v:3,x:complete}})});
 },{price,complete,t});
 await page.goto('/#/live');
 await expect(page.locator('.chart-area canvas').first()).toBeVisible();
 await tick(101);
 const buy=page.getByRole('button',{name:'Long',exact:true});
 await buy.click();
 await page.getByLabel('Alert level').fill('102');
 await page.getByRole('button',{name:'Set alert'}).click();
 await tick(105,true);
 await expect(page.getByText(/closed above/)).toBeVisible();
 await expect(page.getByText(/gross.*fees.*net/)).toBeVisible();
 await page.keyboard.press('h');
 await page.locator('.chart-area').click({position:{x:515,y:225}});
 await expect(page.getByText('Drawings (1)')).toBeVisible();
 await page.evaluate(()=>window.sockets.at(-1).onclose());
 await expect(buy).toBeDisabled();
 await expect(page.locator('.quote')).toContainText('Stale');
 await expect.poll(()=>page.evaluate(()=>window.sockets.length)).toBeGreaterThan(2);
 await expect(page.locator('.quote')).toContainText('Reconnecting');
 await tick(102);
 await expect(buy).toBeEnabled();
 await page.getByRole('link',{name:'replay',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.sockets.every(s=>s.closed))).toBeTruthy();
 await page.getByText('New replay').click();
 await expect(page.locator('.headline')).toContainText('Strict replay');
 await expect(page.getByText(/closed above/)).toHaveCount(0);
 await expect(page.getByLabel('Shortcut Ghost Feed drawing')).toHaveCount(0);
 await page.getByRole('button',{name:'+1',exact:true}).click();
 await page.goBack();
 await expect(page.getByText('Drawings (1)')).toBeVisible();
 await page.reload();
 await expect(page.getByText('Drawings (1)')).toBeVisible();
 expect(errors).toEqual([]);
});
