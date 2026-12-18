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
 await page.getByRole('button',{name:'Trade',exact:true}).click();
 const buy=page.getByRole('button',{name:'Long',exact:true});
 await expect(page.getByLabel('Fee % per side')).toHaveValue('0.05');
 await page.getByLabel('Fee % per side').fill('0.075');
 await buy.click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('binance:um:BTCUSDT:15m:paper'))?.at(-1)?.bps)).toBe(7.5);
 await page.getByRole('button',{name:'Alerts',exact:true}).click();
 await page.getByLabel('Alert level').fill('102');
 await page.getByRole('button',{name:'Set alert'}).click();
 await tick(105,true);
 await expect(page.getByText(/closed above/)).toBeVisible();
 await page.getByRole('button',{name:'Trade',exact:true}).click();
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

test('market picker, scanner and actual RSI pixels survive reload',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const t=Math.floor(Date.now()/900000)*900000;
 await page.route('**/fapi/v1/exchangeInfo',r=>r.fulfill({json:{symbols:['BTCUSDT','TESTUSDT','BADUSDT'].map(symbol=>({
   symbol,quoteAsset:'USDT',contractType:'PERPETUAL',status:symbol==='BADUSDT'?'BREAK':'TRADING'
 }))}}));
 await page.route('**/fapi/v1/klines*',r=>r.fulfill({json:Array.from({length:160},(_,i)=>{
   const start=t+(i-159)*900000;
   return [start,100,110,90,100+Math.sin(i/3)*6,3,start+899999];
 })}));
 await page.goto('/#/live');
 await expect(page.locator('.trade-rail')).toHaveCount(0);
 await page.locator('.pair').click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByRole('button',{name:'TESTUSDT Perpetual',exact:true})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'BADUSDT Perpetual',exact:true})).toHaveCount(0);
 await dialog.getByLabel('Watch TESTUSDT').click();
 await dialog.getByRole('button',{name:'TESTUSDT Perpetual',exact:true}).click();
 await expect(page.locator('.quote')).toContainText('TESTUSDT');
 await page.getByRole('button',{name:'Watchlist',exact:true}).click();
 await page.getByText('Show on chart').click();
 const pixels=()=>page.locator('.chart-area canvas').evaluateAll(nodes=>nodes.some(c=>{
   if(c.width<300||c.height<50)return false;
   const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
   let blue=0;
   for(let i=0;i<data.length;i+=4)if(data[i]===124&&data[i+1]===187&&data[i+2]===255)blue++;
   return blue>50;
 }));
 await expect(page.locator('.legend')).toContainText('RSI 14');
 await expect.poll(pixels).toBe(true);
 await page.reload();
 await expect(page.locator('.pair')).toContainText('TESTUSDT');
 await expect.poll(pixels).toBe(true);
 await page.getByLabel('Remove study RSI 14').click();
 await expect.poll(pixels).toBe(false);
 await page.keyboard.press('i');
 await page.getByLabel('Search studies').fill('rsi');
 await expect(page.locator('.indicator-entry label').first()).toContainText('RSI 14');
 await page.locator('.indicator-entry label').first().click();
 await expect.poll(pixels).toBe(true);
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});
 await page.getByLabel('Drawing tools',{exact:true}).click();
 await expect.poll(()=>page.locator('#drawing-tool-menu').evaluate(n=>n.scrollWidth-n.clientWidth)).toBe(0);
 await expect.poll(()=>page.evaluate(()=>document.body.scrollWidth)).toBe(390);
 expect(errors).toEqual([]);
});

test('a delayed replay response cannot navigate away from Live',async({page})=>{
 await page.goto('/#/replay');
 const start=page.getByText('New replay');
 await expect(start).toBeEnabled();
 let release;
 const hold=new Promise(resolve=>release=resolve);
 await page.route('**/api/sessions',async r=>{
   const response=await r.fetch();
   await hold;
   await r.fulfill({response});
 });
 const pending=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/api/sessions'));
 await start.click();
 await pending;
 await page.locator('[href="#/live"]').click();
 await expect(page.locator('.pair')).toBeVisible();
 const loaded=page.waitForResponse(r=>r.url().includes('/orders?cursor='));
 release();
 await loaded;
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('crl-session'))).toBeTruthy();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 await expect(page).toHaveURL(/#\/live$/);
 await expect(page.locator('.pair')).toBeVisible();
});
