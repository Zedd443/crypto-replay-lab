import React from 'react';
export const defaults={up:'#20b49a',down:'#f15c73',light:false,scale:100,zone:'UTC',columns:1,sync:true,rail:272};
export function preferences(){
 try{return {...defaults,...JSON.parse(localStorage.getItem('crl-settings'))}}catch{return defaults}
}
export function palette(){
 const {light,up,down,zone}=preferences();
 const axis=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hour12:false});
 const full=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 const grid=light?'#e2e7ee':'#1a2230';
 return {series:{upColor:up,wickUpColor:up,downColor:down,wickDownColor:down,borderVisible:false},
   chart:{layout:{fontSize:14,background:{color:light?'#ffffff':'#0d111a'},textColor:light?'#354357':'#a0adbf'},
    grid:{vertLines:{color:grid},horzLines:{color:grid}},
    localization:{timeFormatter:t=>full.format(t*1000)+' '+zone},
    timeScale:{timeVisible:true,secondsVisible:false,tickMarkFormatter:(t,type)=>type>=3?axis.format(t*1000):null}}};
}
export default function Settings({settings,onChange}){
 const set=(key,value)=>onChange({...settings,[key]:value});
 return <main className="settings">
  <h2>Workspace settings</h2>
  <label>Light theme<input type="checkbox" checked={settings.light} onChange={e=>set('light',e.target.checked)}/></label>
  {['up','down'].map(k=><label key={k}>{k==='up'?'Rising':'Falling'} candles<input type="color" value={settings[k]} onChange={e=>set(k,e.target.value)}/></label>)}
  <label>Intraday clock<select value={settings.zone} onChange={e=>set('zone',e.target.value)}>
    {['UTC','Asia/Jakarta','Asia/Makassar','Asia/Jayapura','Europe/London','America/New_York'].map(z=><option key={z}>{z}</option>)}
  </select></label>
  <label>Interface {settings.scale}%<input type="range" min="90" max="125" step="5" value={settings.scale} onChange={e=>set('scale',+e.target.value)}/></label>
  <label>Trade panel {settings.rail}px<input type="range" min="235" max="430" step="5" value={settings.rail} onChange={e=>set('rail',+e.target.value)}/></label>
  <label>Charts<select aria-label="Charts" value={settings.columns} onChange={e=>set('columns',+e.target.value)}>{[1,2,4].map(n=><option key={n}>{n}</option>)}</select></label>
  <label>Link crosshair and time<input type="checkbox" checked={settings.sync} onChange={e=>set('sync',e.target.checked)}/></label>
  <p>Additional charts aggregate the same instrument into higher intervals. The replay cursor, imports and alert history stay in UTC.</p>
  <button onClick={()=>onChange(defaults)}>Reset preferences</button>
 </main>;
}
