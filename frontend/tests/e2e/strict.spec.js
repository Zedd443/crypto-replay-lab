import {test,expect} from '@playwright/test';
test('UTC run, indicator panes, advanced fills, reload and session review',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/#/data');
 await page.getByLabel('Start at UTC close').fill('2026-01-15T00:00');
 await page.getByText('Start here').click();
 await expect(page.locator('.headline')).toContainText('Strict replay · 2026-01-15 00:00');
 await page.getByLabel('Chart type').selectOption('Heikin Ashi');
 await page.keyboard.press('i');
 for(const word of ['Parkinson','Hurst']){
   await page.getByLabel('Search studies').fill(word);
   await page.locator('.indicator-entry label').first().click();
 }
 await expect(page.locator('.chart-area canvas').first()).toBeVisible();
 await page.getByRole('button',{name:'Indicators (3)'}).click();
 await page.getByRole('button',{name:'Trade',exact:true}).click();
 await page.getByText('Advanced paper orders').click();
 const ticket=page.locator('details.market');
 await ticket.getByRole('button',{name:'Long',exact:true}).click();
 await page.getByRole('button',{name:'+1',exact:true}).click();
 await expect(page.locator('.headline')).toContainText('01:00');
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('advanced:'+localStorage.getItem('crl-session'))||'[]').length)).toBe(1);
 if(await ticket.getByText('Close position').count())await ticket.getByText('Close position').click();
 await expect(ticket.getByText('Export trades')).toBeVisible();
 await page.reload();
 await expect(page.locator('.headline')).toContainText('01:00');
 await page.getByRole('button',{name:'Trade',exact:true}).click();
 await page.getByText('Advanced paper orders').click();
 await expect(ticket.getByText('Export trades')).toBeVisible();
 await page.getByRole('link',{name:'research'}).click();
 await page.getByText('Forward returns').click();
 await expect(page.getByRole('columnheader',{name:'Rank IC',exact:true})).toBeVisible();
 expect(errors).toEqual([]);
});
test('settings, linked intervals, secondary study instances and phone viewport',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/#/settings');
 await page.getByRole('combobox',{name:'Charts'}).selectOption('4');
 await page.getByLabel('Light theme').click();
 await page.locator('[href="#/replay"]').click();
 await expect(page.locator('.comparison')).toHaveCount(3);
 await expect(page.locator('.comparison canvas').first()).toBeVisible();
 await page.getByRole('button',{name:'Indicators (1)'}).click();
  await page.getByRole('button',{name:'Configure EMA 50'}).click();
 await page.getByText('Add copy').click();
 await expect(page.getByRole('button',{name:'Indicators (2)'})).toBeVisible();
 await page.keyboard.press('Escape');
 await page.mouse.move(230,310);await page.mouse.wheel(0,-120);
 await page.setViewportSize({width:390,height:844});
 await expect.poll(()=>page.evaluate(()=>document.body.scrollWidth)).toBe(390);
 await page.locator('[href="#/settings"]').click();
 await expect(page.getByLabel('Light theme')).toBeChecked();
 expect(errors).toEqual([]);
});
test('one study, optional comparison, duration and percentage costs',async({page})=>{
 await page.goto('/#/research');
 await page.getByText('Forward returns',{exact:true}).click();
 const panel=page.locator('.evaluation');
 const table=panel.locator('table').first();
 await expect(panel.getByLabel('Second study')).not.toBeVisible();
 await page.getByLabel('Replay timeframe').selectOption('15m');
 await expect(table.locator('tbody tr').nth(2)).toContainText('1h 15m');
 const fee=panel.getByLabel('Fee % per side');
 await expect(fee).toHaveValue('0.05');
 await fee.fill('0.075');
 await expect(panel).toContainText('0.150%');
 const rows=await table.innerText();
 await page.getByText('Compare indicators (optional)').click();
 await panel.getByLabel('Second study').selectOption('parkinson');
 await expect(panel).toContainText('Pearson');
 expect(await table.innerText()).toEqual(rows);
 await expect(panel.getByText(/Independent raw-value diagnostic/)).toBeVisible();
 await expect(panel.locator('table').last().locator('tbody tr')).toHaveCount(6);
 await page.setViewportSize({width:390,height:844});
 await expect.poll(()=>page.evaluate(()=>document.body.scrollWidth)).toBe(390);
});
test('study decision rules and noise ratio travel between Research and Replay',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/#/research');
 const select=page.getByLabel('Backtest signal');
 await expect(select.locator('option')).toHaveCount(126);
 await select.selectOption('kalman');
 await page.getByLabel('Noise ratio Q/R').fill('0.19');
 await page.getByLabel('Kalman rule').selectOption('aligned');
 await expect(page.locator('.rule-description')).toContainText('rising filter');
 await page.getByLabel('Kalman rule').selectOption('price');
 await expect(page.getByText(/BUY when close crosses/)).toBeVisible();
 await expect(page.locator('.rule-preview canvas').first()).toBeVisible();
 await page.getByLabel('Signal exit method').selectOption('bracket');
 await expect(page.getByLabel('Holding period')).toHaveCount(0);
 await expect(page.getByLabel('Stop loss %')).toBeVisible();
 await page.getByText('Show signals on chart').click();
 await page.locator('[href="#/replay"]').click();
 await expect(page.locator('.legend')).toContainText('BUY / SELL');
 await page.locator('.legend button[title*="Kalman"]').click();
 await expect(page.getByLabel('Noise ratio Q/R')).toHaveValue('0.19');
 await page.keyboard.press('Escape');
 await page.locator('[href="#/research"]').click();
 await expect(select).toHaveValue('kalman');
 await expect(page.getByLabel('Noise ratio Q/R')).toHaveValue('0.19');
 await select.selectOption('parkinson');
 await expect(page.locator('.rule-description')).toContainText('Experimental');
 await expect(page.locator('.rule-description')).toContainText('20-bar high');
 expect(errors).toEqual([]);
});

test('Research historical dataset and UTC dates are independent of replay',async({page})=>{
 await page.goto('/#/research');
 await expect(page.getByLabel('Research dataset')).toBeVisible();
 const sid=await page.evaluate(()=>localStorage.getItem('crl-session'));
 const before=await (await page.request.get('/api/sessions/'+sid)).json();
 await page.getByLabel('Research dataset').selectOption('synthetic-demo');
 await expect(page.getByLabel('Research from UTC')).toHaveValue('2026-01-05');
 await page.getByLabel('Research timeframe',{exact:true}).selectOption('1m');
 await page.getByLabel('Research from UTC').fill('2026-01-05');
 await page.getByLabel('Research through UTC').fill('2026-01-06');
 await page.getByRole('button',{name:'Load history'}).click();
 await expect(page.locator('.rule-heading')).toContainText('2,880 closed historical bars');
 await expect(page.locator('.rule-heading')).toContainText('SYNTHETIC/DEMO');
 const after=await (await page.request.get('/api/sessions/'+sid)).json();
 expect(after).toEqual(before);
 await page.getByLabel('Research through UTC').fill('2026-01-07');
 await expect(page.locator('.rule-heading')).toHaveCount(0);
 await page.getByLabel('Research dataset').selectOption('replay');
 await expect(page.locator('.rule-heading')).toContainText('closed replay bars');
});

test('Research controls use readable text and explain an outdated API response',async({page})=>{
 await page.goto('/#/research');
 await expect(page.getByLabel('Research dataset')).toBeVisible();
 await expect(page.getByLabel('Research dataset')).toHaveCSS('font-size','16px');
 await page.route('**/api/research/history?**',r=>r.fulfill({status:404,contentType:'text/html',body:'<!doctype html><html>Not found</html>'}));
 await page.getByLabel('Research dataset').selectOption('synthetic-demo');
 await expect(page.getByRole('alert')).toContainText('Restart the Flask backend');
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByLabel('Research dataset')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
});

test('Refreshing Research discovers all monthly futures coins and rejects out-of-range dates',async({page})=>{
 await page.goto('/#/research');
 await expect(page.getByLabel('Research dataset')).toBeVisible();
 const ids=['BTCUSDT','ETHUSDT','SOLUSDT'];
 const local=ids.map(symbol=>({id:'futures:'+symbol+':fixture',symbol,base_ms:60000,is_demo:0,local_current:true,partition_count:12,source_label:'Monthly Parquet · futures'}));
 await page.route('**/api/datasets',async route=>{
   const response=await route.fetch();
   await route.fulfill({json:[...await response.json(),...local]});
 });
 await page.route('**/api/research/history?**',async route=>{
   const id=new URL(route.request().url()).searchParams.get('dataset_id');
   await route.fulfill({json:{dataset_id:id,symbol:id.split(':')[1],base_ms:60000,is_demo:false,
     first_ms:Date.parse('2026-01-01T00:00:00Z'),end_ms:Date.parse('2026-12-01T00:00:00Z')}});
 });
 await page.getByRole('button',{name:'Refresh datasets'}).click();
 await expect(page.getByLabel('Research dataset')).toHaveValue(local[0].id);
 await expect(page.locator('.research-catalog')).toContainText('3 local futures 1m markets');
 await expect(page.locator('optgroup[label="Futures 1m · monthly folders"] option')).toHaveCount(3);
 await page.getByLabel('Research dataset').selectOption(local[1].id);
 await expect(page.getByLabel('Research through UTC')).toHaveValue('2026-11-30');
 await page.getByLabel('Research through UTC').fill('2026-12-31');
 await expect(page.getByRole('alert')).toContainText('Selected dates exceed');
 await expect(page.getByRole('button',{name:'Load history'})).toBeDisabled();
});

test('Research accepts 30 percent in-sample and explains split without changing full-period totals',async({page})=>{
 await page.goto('/#/research');
 const split=page.getByLabel('In sample %',{exact:true});
 await expect(split).toHaveValue('70');
 const stats=page.locator('.signal-stat-row');
 await expect(stats).toBeVisible();
 const before=await stats.innerText();
 await split.fill('30');
 await expect(split).toHaveAttribute('aria-invalid','false');
 await expect(page.getByText(/In sample 30%.*Out of sample 70%/)).toBeVisible();
 await expect(page.getByRole('table',{name:'Performance breakdown'})).toBeVisible();
 await expect.poll(()=>stats.innerText()).toBe(before);
 await split.fill('0');
 await expect(page.getByRole('alert')).toContainText('In sample %: 1–99');
 await split.fill('95');
 await expect(page.getByRole('table',{name:'Performance breakdown'})).toBeVisible();
});

test('Research strategy settings transfer to chart and edits return to Research',async({page})=>{
 await page.goto('/#/research');
 await page.getByLabel('Backtest signal').selectOption('kalman');
 await page.getByLabel('Signal direction').selectOption('long');
 await page.getByLabel('Signal exit method').selectOption('time');
 await page.getByLabel('Holding period',{exact:true}).fill('50');
 await page.getByLabel('Fee % per side',{exact:true}).fill('0.075');
 await page.getByLabel('Slippage % per fill',{exact:true}).fill('0.01');
 await page.getByRole('button',{name:'Show signals on chart'}).click();
 await page.locator('[href="#/replay"]').click();
 await page.locator('.legend button[title*="Kalman"]').click();
 await expect(page.getByLabel('Strategy direction')).toHaveValue('long');
 await expect(page.getByLabel('Strategy exit method')).toHaveValue('time');
 await expect(page.getByLabel('Strategy Holding period')).toHaveValue('50');
 await expect(page.getByLabel('Strategy Fee % per side')).toHaveValue('0.075');
 await page.getByLabel('Strategy Holding period').fill('20');
 await page.getByLabel('Strategy Holding period').press('Enter');
 await page.keyboard.press('Escape');
 await page.locator('[href="#/research"]').click();
 await expect(page.getByLabel('Holding period',{exact:true})).toHaveValue('20');
 await expect(page.getByLabel('Signal direction')).toHaveValue('long');
});

test('Research imports optimizer results and checks fills independently of the stored report',async({page})=>{
 const pair='BTCUSDT',start=Date.parse('2025-01-01'),end=start+86400000;
 const metadata={id:'futures:BTCUSDT:fixture',symbol:pair,base_ms:60000,local_current:true,is_demo:0,partition_count:1};
 await page.goto('/#/research');
 await expect(page.getByLabel('Research dataset')).toBeVisible();
 await page.route('**/api/datasets',async route=>{
   const r=await route.fetch();await route.fulfill({json:[...await r.json(),metadata]});
 });
 await page.route('**/api/research/history?**',async route=>{
   const candles=Array.from({length:24},(_,i)=>({time:start+i*3600000,open:10,close:10,high:11,low:9,volume:5,complete:true}));
   await route.fulfill({json:{dataset_id:metadata.id,symbol:pair,first_ms:start,end_ms:end,base_ms:60000,
      timeframe:'1h',start,end,candles,expected:24,missing:0}});
 });
 await page.getByRole('button',{name:'Refresh datasets'}).click();
 await expect(page.getByLabel('Research dataset')).toHaveValue(metadata.id);
 const preset={kind:'Benchmark',passed:false,pair,indicator:'sma',minutes:60,start:'2025-01-01',through:'2025-01-01',
    side:'long',parameters:{length:20},holding:5,exitMode:'opposite',n:0,feePct:.05,slippagePct:.01,net_pp:0,stress_pp:0};
 const payload={version:1,candidates:[preset,{...preset,n:1}]};
 await page.getByLabel('Optimizer JSON file').setInputFiles({name:'research_presets.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload))});
 for(const [index,label] of ['Matches notebook','Different from notebook'].entries()){
   await page.getByLabel('Optimizer candidate').selectOption(String(index));
   await expect(page.getByLabel('Research from UTC')).toBeDisabled();
   await page.getByRole('button',{name:'Load history'}).click();
   await expect(page.getByTestId('preset-check')).toContainText(label);
 }
 await page.getByLabel('Fee % per side',{exact:true}).fill('0.1');
 await expect(page.getByTestId('preset-check')).toContainText('Settings changed');
 await page.getByRole('button',{name:'Clear preset'}).click();
 await expect(page.getByLabel('Research from UTC')).toBeEnabled();
});
