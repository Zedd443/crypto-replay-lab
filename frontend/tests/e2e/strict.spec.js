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
 await page.getByText('Advanced paper orders').click();
 await expect(ticket.getByText('Export trades')).toBeVisible();
 await page.getByRole('link',{name:'research'}).click();
 await page.getByText('Forward returns').click();
 await expect(page.getByText('Rank IC')).toBeVisible();
 expect(errors).toEqual([]);
});
