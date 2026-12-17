import React, {useEffect,useRef,useState} from 'react';

export const DRAWING_TOOLS=[
  {id:'trendline',label:'Trendline',key:'T',group:'Lines'},
  {id:'polyline',label:'Multi-point trendline',key:'P',group:'Lines'},
  {id:'horizontal',label:'Horizontal line',key:'H',group:'Lines'},
  {id:'horizontal_ray',label:'Horizontal ray',key:'J',group:'Lines'},
  {id:'vertical',label:'Vertical line',key:'V',group:'Lines'},
  {id:'rectangle',label:'Rectangle',key:'R',group:'Shapes'},
  {id:'fib',label:'Fibonacci retracement',key:'F',group:'Shapes'},
  {id:'ghost_feed',label:'Ghost Feed drawing',key:'G',group:'Forecast'},
  {id:'long',label:'Long R:R drawing',key:'L',group:'Paper trading'},
  {id:'short',label:'Short R:R drawing',key:'S',group:'Paper trading'},
];
export function ToolIcon({kind}){
  const common={fill:'none',stroke:'currentColor',strokeWidth:1.75,
    strokeLinecap:'round',strokeLinejoin:'round'};
  const elements={
    magnet:<><path d="M4 4v9a8 8 0 0 0 16 0V4h-5v9a3 3 0 0 1-6 0V4Z"/><path d="M4 9h5m6 0h5"/></>,
    star:<path d="m12 3 3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z"/>,
    grip:<path d="M9 5v1m6-1v1M9 12v1m6-1v1M9 19v1m6-1v1" strokeWidth="3"/>,
    down:<path d="m6 9 6 6 6-6"/>,
    trendline:<><path d="M4 19 20 5"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="5" r="2"/></>,
    polyline:<><path d="m3 17 6-9 6 6 6-10"/><circle cx="3" cy="17" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="14" r="1.5"/><circle cx="21" cy="4" r="1.5"/></>,
    horizontal:<><path d="M2 12h20"/><circle cx="12" cy="12" r="2"/></>,
    horizontal_ray:<><path d="M4 12h16m-4-4 4 4-4 4"/><circle cx="4" cy="12" r="2"/></>,
    vertical:<><path d="M12 2v20"/><circle cx="12" cy="12" r="2"/></>,
    rectangle:<><rect x="4" y="5" width="16" height="14" rx="1.5"/><circle cx="4" cy="5" r="1.5"/><circle cx="20" cy="19" r="1.5"/></>,
    fib:<><path d="M3 5h18M6 9h15M3 13h18M8 17h13M3 21h18"/></>,
    ghost_feed:<><path d="M3 17 8 10 12 14 18 5l3 4" strokeDasharray="3 2"/><path d="M4 5v5m6-3v8m6-6v8"/></>,
    long:<><path d="M5 20V4m0 0L2 8m3-4 3 4M11 20V9m0 0h8m-8 0 4-4m-4 4 4 4"/><path d="M19 20h-8"/></>,
    short:<><path d="M5 4v16m0 0-3-4m3 4 3-4M11 4v11m0 0h8m-8 0 4-4m-4 4 4 4"/><path d="M19 4h-8"/></>,
  };
  return <svg className="tool-icon" viewBox="0 0 24 24" aria-hidden="true" {...common}>
    {elements[kind]||<circle cx="12" cy="12" r="5"/>}
  </svg>;
}
const storageKey='crl-drawing-favorites';
const initialFavorites=['horizontal','horizontal_ray','trendline','polyline','rectangle','fib','ghost_feed','long','short'];

export default function DrawingTools({strict,open,onOpen,mode,disabled,onSelect,onTrade}){
  const tools=DRAWING_TOOLS.filter(t=>!strict||t.id!=='ghost_feed');
  const menu=useRef(null);
  const bar=useRef(null);
  const grab=useRef(null);
  const [offset,setOffset]=useState({x:0,y:0});
  const [favorites,setFavorites]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(storageKey));
      return Array.isArray(saved)?saved:initialFavorites;
    }catch{return initialFavorites;}
  });
  const choose=tool=>{
    if(disabled)return;
    const next=tool.id==='long'?'long_position':tool.id==='short'?'short_position':tool.id;
    onSelect(mode===next?null:next);
    onOpen(false);
  };
  const toggleFavorite=id=>{
    const next=favorites.includes(id)?favorites.filter(value=>value!==id):[...favorites,id];
    setFavorites(next);
    try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{/* storage unavailable */}
  };
  useEffect(()=>{
    const keyboard=event=>{
      if(event.key==='Escape'){
        if(open)onOpen(false);
        else if(mode)onSelect(null);
        return;
      }
      if(!event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.repeat||
        event.target.closest?.('input,select,textarea,[contenteditable=true]')||disabled)return;
      const tool=tools.find(item=>item.key===event.key.toUpperCase());
      if(tool){event.preventDefault();choose(tool);}
    };
    const outside=event=>{
      if(open&&!menu.current?.contains(event.target))onOpen(false);
    };
    document.addEventListener('keydown',keyboard);
    document.addEventListener('pointerdown',outside);
    return ()=>{
      document.removeEventListener('keydown',keyboard);
      document.removeEventListener('pointerdown',outside);
    };
  },[open,mode,disabled,onOpen,onSelect,onTrade]);

  const startDrag=event=>{
    if(event.button!==0)return;
    const area=bar.current.closest('.chart-frame').getBoundingClientRect();
    const bounds=bar.current.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    grab.current={x:event.clientX,y:event.clientY,offset,
      minX:area.left-bounds.left+6,maxX:area.right-bounds.right-6,
      minY:area.top-bounds.top+6,maxY:area.bottom-bounds.bottom-6};
  };
  const move=event=>{
    const state=grab.current;
    if(!state)return;
    const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
    setOffset({
      x:state.offset.x+clamp(event.clientX-state.x,state.minX,state.maxX),
      y:state.offset.y+clamp(event.clientY-state.y,state.minY,state.maxY),
    });
  };
  const active=tools.find(tool=>tool.id===(mode==='long_position'?'long':mode==='short_position'?'short':mode));
  const pinned=tools.filter(tool=>favorites.includes(tool.id));
  return <>
    <div className="drawing-picker" ref={menu}>
      <button type="button" aria-controls="drawing-tool-menu" aria-expanded={open}
        disabled={disabled&&!open} onClick={()=>onOpen(!open)}>
        {active?active.label:'Drawing tools'} <ToolIcon kind="down"/>
      </button>
      {open&&<div id="drawing-tool-menu" className="drawing-tool-menu" aria-label="Drawing tool choices">
        {['Lines','Shapes','Forecast','Paper trading'].map(group=><section key={group} aria-label={group}>
          <h3>{group}</h3>
          {tools.filter(tool=>tool.group===group).map(tool=><div className="drawing-tool-option" key={tool.id}>
            <button type="button" disabled={disabled} aria-pressed={mode===(tool.id==='long'?'long_position':tool.id==='short'?'short_position':tool.id)} onClick={()=>choose(tool)}>
              <ToolIcon kind={tool.id}/>{tool.label}<kbd>Alt+{tool.key}</kbd>
            </button>
            <button type="button" aria-label={'Favorite '+tool.label} aria-pressed={favorites.includes(tool.id)}
              title={'Favorite '+tool.label} onClick={()=>toggleFavorite(tool.id)}>
              <ToolIcon kind="star"/>
            </button>
          </div>)}
        </section>)}
      </div>}
    </div>
    {pinned.length>0&&<div ref={bar} className="drawing-favorites" aria-label="Drawing shortcuts"
      style={{transform:'translate('+offset.x+'px,'+offset.y+'px)'}}>
      <button type="button" className="drawing-grip" aria-label="Move shortcuts" title="Drag to move shortcuts"
        onPointerDown={startDrag} onPointerMove={move} onPointerUp={()=>{grab.current=null;}}
        onPointerCancel={()=>{grab.current=null;}}><ToolIcon kind="grip"/></button>
      {pinned.map(tool=><button key={tool.id} type="button" aria-label={'Shortcut '+tool.label}
        title={tool.label+' (Alt+'+tool.key+')'} disabled={disabled}
        aria-pressed={mode===(tool.id==='long'?'long_position':tool.id==='short'?'short_position':tool.id)} className={'shortcut-'+tool.id} onClick={()=>choose(tool)}><ToolIcon kind={tool.id}/></button>)}
    </div>}
  </>;
}
