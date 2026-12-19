import {rules,ruleFor,kalmanModes,signalsFor} from './tradingRules.js';
import {selectRule,useSelection} from './signalSelection.js';
import {backtestSignal} from './signalBacktest.js';
import {strategyOptions,executionOptions,strategyMarkers} from './strategyOptions.js';
import {duration} from './holding.js';
import {History,Layers,ChartNoAxesCombined,Camera,Download,Maximize,Minimize,Scan,RotateCcw,X,SlidersHorizontal} from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { createChart, BarSeries, AreaSeries, CandlestickSeries, HistogramSeries, LineSeries, CrosshairMode, createSeriesMarkers } from 'lightweight-charts';
import BracketOverlay from './BracketOverlay.jsx';
import DrawingTools, {DRAWING_TOOLS,ToolIcon} from './DrawingTools.jsx';
import ShapeOverlay from './ShapeOverlay.jsx';
import {searchStudies,calculateIndicator, INDICATORS, INDICATOR_SETTINGS, DEFAULT_INDICATOR_OPTIONS} from './indicators.js';
import {FIB_LEVELS} from './research.js';
import {aggregateClosed} from './conditions.js';
import Compare from './Compare.jsx';
import {palette,preferences} from './Settings.jsx';
import {studies} from './studies.js';
import {chartRows} from './charts.js';
import {TF_MILLISECONDS,futureSlots} from './ghostScenario.js';
import {archivedDrawingIds,visibleChartDrawings,visibleTradeMarkers} from './drawingLayers.js';

const types={Candles:CandlestickSeries,Bars:BarSeries,Line:LineSeries,Area:AreaSeries,'Heikin Ashi':CandlestickSeries};
export default function ChartPanel(props){
  const [type,setType]=React.useState(()=>localStorage.getItem('crl-type')||'Candles');
  return <Chart key={type} {...props} type={type} changeType={value=>{localStorage.setItem('crl-type',value);setType(value)}}/>;
}
function Chart({ plot,clearPlot,type,changeType,strict, candles, timeframe, sessionId, drawings:objects, drawingMode, onNewLine, onUpdateDrawing, busy, onDrawingMode, onRemoveDrawing, fullscreen, onToggleFullscreen, paperPosition, onAdjustPosition, positionLocked, onTradeShortcut,
  selectedDrawing, onSelectDrawing, orders=[] }) {
  const count=preferences().columns;
  const [magnet,snap]=React.useState(()=>localStorage.getItem('crl-magnet')==='true');
  const magnetRef=useRef(magnet);magnetRef.current=magnet;
  const [flags,setFlags]=React.useState(()=>JSON.parse(localStorage.getItem('layer:'+sessionId)||'{}'));
  React.useEffect(()=>setFlags(JSON.parse(localStorage.getItem('layer:'+sessionId)||'{}')),[sessionId]);
  function flag(id,name){
    const next={...flags,[id]:{...flags[id],[name]:!flags[id]?.[name]}};
    setFlags(next);localStorage.setItem('layer:'+sessionId,JSON.stringify(next));
  }
  const drawings=React.useMemo(()=>objects.filter(d=>!flags[d.id]?.hidden)
    .map(d=>flags[d.id]?.locked?{...d,locked:true}:d),[objects,flags]);
  React.useEffect(()=>{
    const outside=e=>{
      if(e.key==='Escape'||e.type==='pointerdown'&&!e.target.closest('.chart-drawing-tools')){
        setIndicatorMenu(false);setDrawingListOpen(false);
      }
    };
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',outside);
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',outside)};
  },[]);
  const rootRef = useRef(null);
  const chartRef = useRef(null);
  const candleSeriesRef = useRef(null);
  const volumeSeriesRef = useRef(null);
  const [ghostRange,setGhostRange]=React.useState(.35);
  const [ghostVariance,setGhostVariance]=React.useState(.2);
  const drawingModeRef = useRef(drawingMode);
  const onNewLineRef = useRef(onNewLine);
  const chartLinesRef = useRef([]);
  const drawingPriceLabelsRef = useRef([]);
  const candlesRef=useRef(candles);
  const timeframeRef=useRef(timeframe);
  candlesRef.current=candles;
  timeframeRef.current=timeframe;
  const trendlinesRef = useRef([]);
  const indicatorSeries = useRef(new Map());
  const indicatorMarkers = useRef(null);
  const displayedRef = useRef({key:null,length:0,last:null});
  const [stars,star]=React.useState(()=>JSON.parse(localStorage.getItem('study-stars')||'[]'));
  const [filter,filterBy]=React.useState('All');
  const [query,search]=React.useState("");
  const [editing,editStudy]=React.useState(null);
  const [indicatorMenu,setIndicatorMenu] = React.useState(false);
  useEffect(()=>{
    if(!indicatorMenu){search('');filterBy('All');editStudy(null)}
  },[indicatorMenu]);
  const [enabled,setEnabled] = React.useState(()=>{
    try{return JSON.parse(localStorage.getItem('crl-enabled-indicators')||'["ema"]');}catch{return ['ema'];}
  });
  useEffect(()=>{
    if(!plot)return;
    selectRule(plot,parameters[plot]);
    setEnabled(ids=>ids.includes(plot)?ids:[...ids,plot]);
    clearPlot();
  },[plot,clearPlot]);
  const [parameters,setParameters]=React.useState(()=>{
    try{return {...DEFAULT_INDICATOR_OPTIONS,...JSON.parse(localStorage.getItem('crl-indicator-settings')||'{}')};}
    catch{return DEFAULT_INDICATOR_OPTIONS;}
  });
  const [drawingColor,setDrawingColor]=React.useState(()=>{
    try{return localStorage.getItem('crl-drawing-color')||'#f0c266';}catch{return '#f0c266';}
  });
  const selectedRule=useSelection();
  React.useEffect(()=>{
    function apply(event){
      const {id,parameters:opts}=event.detail;
      setEnabled(ids=>ids.includes(id)?ids:[...ids,id]);
      setParameters(old=>({...old,[id]:opts}));
    }
    window.addEventListener('plot-signal',apply);
    return ()=>window.removeEventListener('plot-signal',apply);
  },[]);
  React.useEffect(()=>{
    const id=selectedRule?.id;
    if(!id)return;
    if(!enabled.includes(id)){selectRule(null);return}
    const opts=parameters[id]||{};
    if(opts.higher||opts.source&&opts.source!=='close')selectRule(null);
    else if(JSON.stringify(opts)!==JSON.stringify(selectedRule.parameters))selectRule(id,opts);
  },[enabled,parameters,selectedRule]);
  const catalog=React.useMemo(()=>{
    const copies=enabled.filter(key=>key.includes('#')).flatMap(key=>{
      const item=INDICATORS.find(row=>row[0]===key.split('#')[0]);
      return item?[[key,item[1]+' · '+key.split('#')[1],...item.slice(2)]]:[];
    });
    return [...INDICATORS,...copies];
  },[enabled]);
  const activeIndicators=React.useMemo(()=>enabled.flatMap(id=>{
    const item=catalog.find(row=>row[0]===id);
    if(!item)return [];
    const [,label,kind]=item,opts=parameters[id]||{},base=id.split('#')[0];
    let rows=candles;
    if(opts.higher&&TF_MILLISECONDS[opts.higher]>TF_MILLISECONDS[timeframe]&&TF_MILLISECONDS[opts.higher]%TF_MILLISECONDS[timeframe]===0){
      rows=aggregateClosed(candles,timeframe,opts.higher).map(c=>({...c,time:c.end-TF_MILLISECONDS[timeframe]}));
    }
    const source=opts.source||'close';
    if(source!=='close')rows=rows.map(c=>({...c,close:c[source]}));
    const output=calculateIndicator(base,rows,opts);
    if(selectedRule?.id===id&&!opts.higher&&source==='close'){
      const span=TF_MILLISECONDS[timeframe],events=signalsFor(base,rows,opts,span,output);
      output.markers=selectedRule.strategy.markerMode==='raw'?events:strategyMarkers(
        backtestSignal(rows,events,executionOptions(selectedRule.strategy,span)),rows);
    }
    return [{id,label,kind,bars:rows.length,...output}];
  }),[enabled,candles,parameters,catalog,timeframe,selectedRule]);
  function duplicate(id){
    const base=id.split('#')[0];
    let suffix=2;while(enabled.includes(base+'#'+suffix))suffix++;
    const key=base+'#'+suffix;
    setParameters({...parameters,[key]:{...parameters[id],color:'#c99aff'}});
    setEnabled([...enabled,key]);
  }
  function moveUp(id){
    const index=enabled.indexOf(id),next=enabled.slice();
    if(index<1)return;
    [next[index],next[index-1]]=[next[index-1],next[index]];
    setEnabled(next);
  }
  React.useEffect(()=>{try{localStorage.setItem('crl-enabled-indicators',JSON.stringify(enabled));}catch{/* ignored */}},[enabled]);
  React.useEffect(()=>{try{localStorage.setItem('crl-indicator-settings',JSON.stringify(parameters));}catch{/* ignored */}},[parameters]);
  const updateParameter=(id,key,value)=>setParameters(old=>({...old,[id]:{...(old[id]||{}),[key]:Number(value)}}));
  const toggleIndicator=id=>{
    if(enabled.includes(id)){
      if(selectedRule?.id===id)selectRule(null);
      setEnabled(enabled.filter(item=>item!==id));
    }else{
      setEnabled([...enabled,id]);
      if(rules[id])selectRule(id,parameters[id]);
    }
  };
  const firstAnchor = useRef(null);
  const polyPoints = useRef([]);
  const [polyCount,setPolyCount]=React.useState(0);
  const finishPolyline=useRef(null);
  const cancelPolyline=useRef(null);
  const busyRef = useRef(busy);
  const [awaitingEnd,setAwaitingEnd] = React.useState(false);
  const [drawingListOpen,setDrawingListOpen] = React.useState(false);
  const [toolMenu,setToolMenu] = React.useState(false);
  const [showArchived,setShowArchived]=React.useState(false);
  const [showClosedMarkers,setShowClosedMarkers]=React.useState(()=>{
    try{return localStorage.getItem('crl-show-closed-trades')==='true';}
    catch{return false;}
  });
  const toggleClosedHistory=()=>{
    setShowClosedMarkers(previous=>{
      const next=!previous;
      try{localStorage.setItem('crl-show-closed-trades',String(next));}catch{/* unavailable */}
      return next;
    });
  };
  const hasOpenPosition=paperPosition?.status==='open';
  const archived=React.useMemo(()=>archivedDrawingIds(orders),[orders]);
  const shapes=React.useMemo(()=>visibleChartDrawings(drawings,orders,showArchived).filter(d=>d.timeframe===timeframe &&
    ['horizontal','horizontal_ray','vertical','trendline','polyline','rectangle','fib','ghost_feed','long_position','short_position'].includes(d.kind)),[drawings,orders,timeframe,showArchived]);
  const showToolMenu=open=>{
    setToolMenu(open);
    if(open){setDrawingListOpen(false);setIndicatorMenu(false);}
  };
  const setSelectedDrawing=onSelectDrawing;
  const [draftShape,setDraftShape] = React.useState(null);
  const chosen=drawings.find(d=>d.id===selectedDrawing);
  const chooseColor=value=>{
    setDrawingColor(value);
    try{localStorage.setItem('crl-drawing-color',value);}catch{/* ignored */}
    if(chosen&&!chosen.locked)onUpdateDrawing(chosen.id,{color:value});
  };
  busyRef.current = busy;
  React.useEffect(()=>{
    const handler=event=>{
      const el=event.target;
      if(el?.closest?.('input,textarea,select,[contenteditable="true"]')||
        event.ctrlKey||event.metaKey||event.altKey)return;
      if(event.key==='i')setIndicatorMenu(v=>!v);
      if(!busy&&sessionId&&['t','h','f'].includes(event.key))onDrawingMode({t:'trendline',h:'horizontal',f:'fib'}[event.key]);
      if(event.key==='Escape'){
        setIndicatorMenu(false);setDrawingListOpen(false);
        if(drawingModeRef.current==='polyline'){
          cancelPolyline.current?.();event.preventDefault();return;
        }
        if(selectedDrawing){setSelectedDrawing(null);event.preventDefault();}
        return;
      }
      if(event.key==='Enter'&&drawingModeRef.current==='polyline'&&polyPoints.current.length>=3){
        event.preventDefault();finishPolyline.current?.();return;
      }
      if(['Delete','Backspace'].includes(event.key)&&selectedDrawing&&!busy&&!chosen?.locked){
        event.preventDefault();onRemoveDrawing?.(selectedDrawing);
        setSelectedDrawing(null);
      }
    };
    document.addEventListener('keydown',handler);
    return()=>document.removeEventListener('keydown',handler);
  },[selectedDrawing,busy,onRemoveDrawing,onSelectDrawing,chosen]);
  const resetAnchor = () => {
    firstAnchor.current = null;
    polyPoints.current=[];
    setPolyCount(0);
    setAwaitingEnd(false);
  };

  useEffect(() => {
    resetAnchor();
    setDraftShape(null);
  }, [drawingMode, timeframe, sessionId]);
  drawingModeRef.current = drawingMode;
  cancelPolyline.current=()=>{polyPoints.current=[];setPolyCount(0);setDraftShape(null);setAwaitingEnd(false);};
  finishPolyline.current=()=>{
    const points=polyPoints.current;
    if(points.length<3)return;
    onNewLineRef.current?.({kind:'polyline',price:points[0].price,end_price:points.at(-1).price,
      anchor_start:points[0].time,anchor_end:points.at(-1).time,points});
    cancelPolyline.current?.();
  };
  onNewLineRef.current = drawing=>{
    onNewLine?.({...drawing,color:drawingColor,
      ...(drawing.kind==='ghost_feed'?{ghost_range:ghostRange,ghost_variance:ghostVariance}:{})});
    onDrawingMode?.(null);
  };

  useEffect(() => {
    if (!rootRef.current) return;
    const colors=palette();
    const chart = createChart(rootRef.current, {
      autoSize: true,
      ...colors.chart,
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { ...colors.chart.timeScale,borderColor: '#33465e', timeVisible: true, secondsVisible: false },
      rightPriceScale: { borderColor: '#33465e', autoScale: true },
      handleScroll: true, handleScale: true,
    });
    const series = chart.addSeries(types[type], {
      color:'#6da7ff',lineColor:'#6da7ff',lineWidth:2,
      topColor:'#528cff55',bottomColor:'#528cff08',
      ...colors.series,
      borderVisible: false, priceLineVisible: true,
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    // Ghost Feed is rendered as an editable drawing, separate from market OHLCV.
    chartRef.current=chart;
    displayedRef.current={key:null,length:0,last:null};
    candleSeriesRef.current=series;
    volumeSeriesRef.current=volume;
    indicatorMarkers.current=createSeriesMarkers(series,[]);
    const pane=chart.panes()[0].getHTMLElement();
    let pointerStart=null;
    let dragStart=null;
    function priceAt(time,y){
      const price=series.coordinateToPrice(y);
      if(!magnetRef.current||price==null)return price;
      const bar=candlesRef.current.find(c=>c.time===time*1000);
      if(!bar)return price;
      return [bar.open,bar.high,bar.low,bar.close].reduce((a,b)=>Math.abs(b-price)<Math.abs(a-price)?b:a);
    }
    const point=(event)=>{
      const bounds=pane.getBoundingClientRect(),scale=chart.timeScale();
      const x=event.clientX-bounds.left-chart.priceScale('left').width();
      const y=event.clientY-bounds.top;
      if(x<0||x>=scale.width()||y<0||y>=bounds.height)return null;
      const time=scale.coordinateToTime(x);
      const price=priceAt(time,y);
      return typeof time==='number'&&Number.isFinite(price)&&price>0?
        {time:time*1000,price}:null;
    };
    const makeDraft=(first,last,kind)=>{
      if(!first||!last||first.time===last.time)return null;
      const [a,b]=first.time<last.time?[first,last]:[last,first];
      if(['rectangle','fib','trendline','ghost_feed'].includes(kind))return {id:'draft',kind,price:a.price,end_price:b.price,
        anchor_start:a.time,anchor_end:b.time};
      const diff=Math.abs(last.price-first.price);
      if(diff<=0||!Number.isFinite(diff))return null;
      const direction=kind==='long_position'?1:-1;
      const stop=first.price-direction*diff;
      const target=first.price+direction*2*diff;
      if(stop<=0||target<=0)return null;
      return {id:'draft',kind,price:first.price,end_price:stop,
        take_profit:target,anchor_start:a.time,anchor_end:b.time};
    };
    const onPointerDown=(event)=>{
      pointerStart={x:event.clientX,y:event.clientY};
      const kind=drawingModeRef.current;
      if(busyRef.current||event.button!==0||!['rectangle','fib','ghost_feed','long_position','short_position'].includes(kind))return;
      const anchor=point(event);
      if(!anchor)return;
      dragStart={anchor,x:event.clientX,y:event.clientY,kind};
      pane.setPointerCapture(event.pointerId);
      event.preventDefault();event.stopPropagation();
    };
    const onPointerMove=event=>{
      const p=point(event);
      if(!dragStart){
        if(drawingModeRef.current==='polyline'&&polyPoints.current.length&&p){
          const all=[...polyPoints.current,p];
          setDraftShape({id:'draft',kind:'polyline',price:all[0].price,end_price:all.at(-1).price,
            anchor_start:all[0].time,anchor_end:all.at(-1).time,points:all});
        }else if(firstAnchor.current&&p&&['trendline','rectangle','fib','ghost_feed'].includes(drawingModeRef.current))
          setDraftShape(makeDraft(firstAnchor.current,p,drawingModeRef.current));
        return;
      }
      setDraftShape(p?makeDraft(dragStart.anchor,p,dragStart.kind):null);
      event.preventDefault();event.stopPropagation();
    };
    const onPointerUp=event=>{
      if(!dragStart)return;
      const start=dragStart;
      const p=point(event);
      const drawing=p?makeDraft(start.anchor,p,start.kind):null;
      dragStart=null;
      const moved=Math.abs(event.clientX-start.x)>7&&Math.abs(event.clientY-start.y)>3;
      if(drawing&&moved){
        resetAnchor();setDraftShape(null);
        const {id,...payload}=drawing;
        onNewLineRef.current?.(payload);
      }else if(['rectangle','fib','ghost_feed'].includes(start.kind)){
        if(firstAnchor.current){
          const completed=p?makeDraft(firstAnchor.current,p,start.kind):null;
          if(completed){resetAnchor();setDraftShape(null);
            const {id,...payload}=completed;onNewLineRef.current?.(payload);}
        }else{firstAnchor.current=start.anchor;setAwaitingEnd(true);}
      }else if(['long_position','short_position'].includes(start.kind)){
        setDraftShape(null);
        // One-click placement: default SL 1%, TP 2%; immediately editable.
        const anchor=start.anchor,scale=chart.timeScale(),bounds=pane.getBoundingClientRect();
        const x=event.clientX-bounds.left-chart.priceScale('left').width();
        const before=scale.coordinateToTime(Math.max(0,x-110));
        const seriesBars=candlesRef.current;
        const fallback=seriesBars[Math.max(0,seriesBars.length-12)]?.time;
        const first=typeof before==='number'&&before*1000<anchor.time?before*1000:fallback;
        const long=start.kind==='long_position',stop=anchor.price*(long?.99:1.01),target=anchor.price*(long?1.02:.98);
        if(first!=null&&first<anchor.time&&stop>0&&target>0){
          onNewLineRef.current?.({kind:start.kind,price:anchor.price,end_price:stop,take_profit:target,
            anchor_start:first,anchor_end:anchor.time});
        }
      }
      try{pane.releasePointerCapture(event.pointerId);}catch{/* capture already lost */}
      event.preventDefault();event.stopPropagation();
    };
    const onClick=(event) => {
      if(!drawingModeRef.current){setSelectedDrawing(null);return;}
      if (busyRef.current ||
          ['rectangle','fib','ghost_feed','long_position','short_position'].includes(drawingModeRef.current) || !pointerStart ||
          Math.hypot(event.clientX-pointerStart.x,event.clientY-pointerStart.y)>5) return;
      const bounds=pane.getBoundingClientRect();
      const scale=chart.timeScale();
      const x=event.clientX-bounds.left-chart.priceScale('left').width();
      const y=event.clientY-bounds.top;
      if(x<0 || x>=scale.width() || y<0 || y>=bounds.height)return;
      const time=scale.coordinateToTime(x);
      if(typeof time!=='number')return;
      const price=priceAt(time,y);
      if (price == null || !Number.isFinite(price) || price<=0) return;
      if (drawingModeRef.current === 'horizontal') {
        onNewLineRef.current({kind:'horizontal',price});
        return;
      }
      const anchor = {time:time*1000,price};
      const kind=drawingModeRef.current;
      if(kind==='horizontal_ray'||kind==='vertical'){
        onNewLineRef.current({kind,price,anchor_start:anchor.time});
        return;
      }
      if(kind==='polyline'){
        const points=polyPoints.current;
        if(points.length && anchor.time<=points.at(-1).time)return;
        polyPoints.current=[...points,anchor];setPolyCount(polyPoints.current.length);
        setAwaitingEnd(true);
        return;
      }
      if (!firstAnchor.current) {
        firstAnchor.current = anchor;
        setAwaitingEnd(true);
        return;
      }
      if (firstAnchor.current.time === anchor.time) return;
      const draft=makeDraft(firstAnchor.current,anchor,kind);
      resetAnchor();setDraftShape(null);
      if(draft){const {id,...drawing}=draft;onNewLineRef.current(drawing);}
      else{
        const [start,end]=[firstAnchor.current,anchor].sort((a,b)=>a.time-b.time);
        onNewLineRef.current({kind,price:start.price,end_price:end.price,
          anchor_start:start.time,anchor_end:end.time});
      }
    };
    pane?.addEventListener('pointerdown',onPointerDown,true);
    pane?.addEventListener('pointermove',onPointerMove,true);
    pane?.addEventListener('pointerup',onPointerUp,true);
    pane?.addEventListener('pointercancel',onPointerUp,true);
    pane?.addEventListener('click',onClick);
    const onDoubleClick=event=>{
      if(drawingModeRef.current==='polyline'&&polyPoints.current.length>=3){
        event.preventDefault();event.stopPropagation();finishPolyline.current?.();
      }
    };
    pane?.addEventListener('dblclick',onDoubleClick);
    return () => {
      pane?.removeEventListener('pointerdown',onPointerDown,true);
      pane?.removeEventListener('pointermove',onPointerMove,true);
      pane?.removeEventListener('pointerup',onPointerUp,true);
      pane?.removeEventListener('pointercancel',onPointerUp,true);
      pane?.removeEventListener('click',onClick);
      pane?.removeEventListener('dblclick',onDoubleClick);
      indicatorMarkers.current?.detach();
      indicatorMarkers.current=null;
      indicatorSeries.current.clear();
      chart.remove();
      chartLinesRef.current=[];
      trendlinesRef.current=[];
      chartRef.current=null;
      candleSeriesRef.current=null;
      volumeSeriesRef.current=null;
    };
  }, []);

  useEffect(() => {
    const chart=chartRef.current;
    const series=candleSeriesRef.current;
    const vol=volumeSeriesRef.current;
    if (!chart || !series || !vol) return;
    const ohlc=chartRows(candles,type);
    // Whitespace is part of the chart time grid, not real future OHLCV data.
    // This grants drawing anchors and timeToCoordinate positions past the replay frontier.
    const streaming=sessionId?.startsWith("binance:");
    const slots=streaming?[]:futureSlots(candles.at(-1)?.time,timeframe).map(t=>({time:t/1000}));
    if(candles.length&&displayedRef.current.key!==sessionId+':'+timeframe){
      const price=candles.at(-1).close;
      const precision=price>=100?2:Math.min(10,Math.max(4,5-Math.floor(Math.log10(price))));
      series.applyOptions({priceFormat:{type:'price',precision,minMove:10**-precision}});
    }
    const chartData=[...ohlc,...slots];
    const volumeBars=candles.map(c=>({
      time:c.time/1000,value:c.volume,color:c.close>=c.open?'#286c61':'#784448'
    }));
    const key=sessionId+':'+timeframe, prev=displayedRef.current;
    const scale=chart.timeScale(), visible=scale.getVisibleLogicalRange();
    if(prev.key&&prev.key!==key&&visible)try{
      localStorage.setItem('crl-view:'+prev.key,JSON.stringify(visible));
    }catch{/* storage disabled */}
    const last=ohlc.at(-1)?.time??null;
    displayedRef.current={key,length:ohlc.length,last,first:candles[0]};
    // Cannot use incremental series.update after a trailing future whitespace grid.
    if(streaming&&last&&prev.key===key&&prev.first===candles[0]&&prev.last===last){
      series.update(ohlc.at(-1));vol.update(volumeBars.at(-1));return;
    }
    series.setData(chartData);vol.setData(volumeBars);
    if(prev.key!==key){
      let saved=null;
      try{saved=JSON.parse(localStorage.getItem('crl-view:'+key)||'null');}catch{/* ignore */}
      if(saved&&Number.isFinite(saved.from)&&Number.isFinite(saved.to)){
        scale.setVisibleLogicalRange(saved);
      }else showRecent(chart,candles.length,hasOpenPosition);
    }else if(visible&&streaming&&prev.first&&candles[0]?.time<prev.first.time){
      const shift=candles.findIndex(c=>c.time===prev.first.time);
      if(shift>=0)scale.setVisibleLogicalRange({from:visible.from+shift,to:visible.to+shift});
    }else if(visible&&visible.to>=prev.length-1&&last!==prev.last){
      const shift=ohlc.length-prev.length;
      scale.setVisibleLogicalRange({from:visible.from+shift,to:visible.to+shift});
    }else if(visible&&Number.isFinite(visible.from)&&Number.isFinite(visible.to)){
      scale.setVisibleLogicalRange(visible);
    }
  }, [candles,timeframe,sessionId]);

   useEffect(()=>{
    const scale=chartRef.current?.timeScale();
    if(!scale)return;
    const save=range=>{
      const key=displayedRef.current.key;
      if(!key||!range||!Number.isFinite(range.from)||!Number.isFinite(range.to))return;
      try{localStorage.setItem('crl-view:'+key,JSON.stringify(range));}catch{/* ignore */}
    };
    scale.subscribeVisibleLogicalRangeChange(save);
    return()=>scale.unsubscribeVisibleLogicalRangeChange(save);
  },[]);

  useEffect(() => {
    const series=candleSeriesRef.current;
    if (!series) return;
    for (const pl of chartLinesRef.current) series.removePriceLine(pl);
    chartLinesRef.current=drawings.filter(d=>d.kind==='horizontal').map(d=>series.createPriceLine({
      price:d.price, color:d.color||'#f0c266',lineWidth:2,lineStyle:2,
      axisLabelVisible:true,title:'User S/R'
    }));
    const chart=chartRef.current;
    for (const line of trendlinesRef.current) chart.removeSeries(line);
    const times = new Set(candles.map(c=>c.time));
    trendlinesRef.current=drawings.filter(d=>d.kind==='trendline' && d.timeframe===timeframe && (d.extend_mode||'none')==='none' &&
      times.has(d.anchor_start) && times.has(d.anchor_end)).map(d=>{
      const line=chart.addSeries(LineSeries,{color:d.color||'#f0c266',lineWidth:2,
        priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,
        autoscaleInfoProvider:()=>null});
      line.setData([{time:d.anchor_start/1000,value:d.price},{time:d.anchor_end/1000,value:d.end_price}]);
      return line;
    });
  }, [drawings,candles,timeframe,selectedDrawing]);

  useEffect(()=>{
    const series=candleSeriesRef.current;
    if(!series)return;
    for(const line of drawingPriceLabelsRef.current)series.removePriceLine(line);
    const selected=drawings.find(d=>d.id===selectedDrawing);
    const visible=visibleChartDrawings(drawings,orders,showArchived).filter(d=>d.timeframe===timeframe).slice(-25);
    const levels=[];
    for(const d of visible){
      if(!Number.isFinite(d.price))continue;
      if(d.kind!=='horizontal')levels.push({price:d.price,color:d.color||'#f0c266',
        label:d.kind==='long_position'?'Entry':d.kind==='fib'?'Fib 0':'Drawing'});
      if(d.id===selectedDrawing){
        if(Number.isFinite(d.end_price))levels.push({price:d.end_price,color:d.color||'#f0c266',
          label:d.kind==='long_position'||d.kind==='short_position'?'SL':'End'});
        if(Number.isFinite(d.take_profit))levels.push({price:d.take_profit,color:'#48d6ab',label:'TP'});
        if(d.kind==='fib')for(const ratio of FIB_LEVELS.slice(1,-2)){
          levels.push({price:d.price+(d.end_price-d.price)*ratio,color:d.color||'#f0c266',
            label:(ratio*100).toFixed(1)+'%'});
        }
      }
    }
    drawingPriceLabelsRef.current=levels.map(l=>series.createPriceLine({
      price:l.price,color:l.color,lineWidth:1,lineStyle:2,
      lineVisible:false,axisLabelVisible:true,title:l.label
    }));
    return()=>{for(const line of drawingPriceLabelsRef.current)series.removePriceLine(line);
      drawingPriceLabelsRef.current=[];};
  },[drawings,orders,timeframe,selectedDrawing,showArchived]);

  useEffect(()=>{
    const series=indicatorMarkers.current;
    if(!series)return;
    const bars=new Set(candles.map(c=>c.time/1000));
    const tradeMarkers=visibleTradeMarkers(orders,showClosedMarkers).flatMap(order=>{
      const direction=order.side==='long';
      const output=[];
      if(order.entry_ms!=null){
        const target=candles.findLast(c=>c.time<=order.entry_ms && c.time+(timeframe==='1m'?60000:0)>0);
        if(target&&bars.has(target.time/1000))output.push({
          time:target.time/1000,position:direction?'belowBar':'aboveBar',
          color:direction?'#45d5b1':'#ff8b93',shape:direction?'arrowUp':'arrowDown',
          text:(order.status==='closed'?(direction?'L':'S'):(direction?'LONG':'SHORT'))+
            ' '+order.entry_price.toFixed(2)
        });
      }
      if(order.exit_ms!=null&&order.status==='closed'){
        const target=candles.findLast(c=>c.time<=order.exit_ms);
        if(target&&bars.has(target.time/1000))output.push({
          time:target.time/1000,position:direction?'aboveBar':'belowBar',
          color:order.pnl>=0?'#45d5b1':'#ff647b',shape:'circle',
          text:(order.exit_reason||'EXIT').toUpperCase()+' '+(order.pnl>=0?'+':'')+order.pnl.toFixed(2)
        });
      }
      return output;
    });
    const indicators=activeIndicators.flatMap(item=>{
      const marks=item.markers||[];
      return marks.map((m,i)=>{
        if(!['BUY','SELL'].includes(m.text))return m;
        const step=TF_MILLISECONDS[timeframe]/1000;
        const dense=[marks[i-1],marks[i+1]].some(other=>other&&Math.abs(m.time-other.time)<6*step);
        return dense?{...m,text:m.text==='BUY'?'B':'S'}:m;
      });
    });
    series.setMarkers([...indicators,...tradeMarkers].sort((a,b)=>a.time-b.time));
  },[activeIndicators,orders,candles,timeframe,showClosedMarkers]);

  useEffect(()=>{
    const chart=chartRef.current;
    if(!chart)return;
    const next=new Set(activeIndicators.flatMap(item=>(item.series||[]).map(line=>item.id+line.label)));
    for(const [key,series] of indicatorSeries.current){
      if(!next.has(key)){
        chart.removeSeries(series);
        indicatorSeries.current.delete(key);
      }
    }
    let paneIndex=0;
    for(const indicator of activeIndicators){
      const pane=indicator.kind==='pane'?++paneIndex:0;
      for(const line of indicator.series||[]){
        const key=indicator.id+line.label;
        let series=indicatorSeries.current.get(key);
        if(!series){
          series=chart.addSeries(line.kind==='histogram'?HistogramSeries:LineSeries,{
            color:line.color,lineWidth:2,title:"",priceLineVisible:false,
            lastValueVisible:true,crosshairMarkerVisible:true,
            ...(pane?{priceFormat:{type:'custom',minMove:1e-10,formatter:n=>String(+n.toPrecision(5))}}:{}),
          },pane);
          indicatorSeries.current.set(key,series);
        }
        if(series.getPane().paneIndex()!==pane)series.moveToPane(pane);
        series.applyOptions({color:parameters[indicator.id]?.color||line.color,lineStyle:parameters[indicator.id]?.style||0});
        series.setData(line.points);
      }
    }
    const panes=chart.panes();
    if(panes.length>1&&panes[0].getStretchFactor()===1)panes[0].setStretchFactor(3);
    // Signal and executed-trade markers share the main candlestick series.
  },[activeIndicators]);

  useEffect(()=>{
    const series=candleSeriesRef.current;
    series?.applyOptions({autoscaleInfoProvider:original=>{
      const scale=original();
      if(!scale?.priceRange || !paperPosition)return scale;
      const {entry_price,take_profit,stop_loss}=paperPosition;
      return {...scale,priceRange:{
        minValue:Math.min(scale.priceRange.minValue,entry_price,take_profit,stop_loss),
        maxValue:Math.max(scale.priceRange.maxValue,entry_price,take_profit,stop_loss),
      }};
    }});
  },[paperPosition]);

  const reset=()=>{
    const chart=chartRef.current;
    if(!chart)return;
    chart.priceScale('right').applyOptions({autoScale:true});
    showRecent(chart,candles.length,hasOpenPosition);
  };

  return <div className={"chart-group layout-"+count}><div className="chart-frame">
    <div ref={rootRef} className="chart-area" aria-label="Interactive replay candlestick chart" />
    {paperPosition?.status==='open'&&<BracketOverlay key={paperPosition.id} position={paperPosition} chart={chartRef}
      series={candleSeriesRef} candles={candles} disabled={positionLocked||paperPosition.status!=='open'}
      onAdjust={onAdjustPosition}/>}
    {(shapes.length>0||draftShape)&&<ShapeOverlay chart={chartRef} series={candleSeriesRef}
      drawings={shapes} draft={draftShape?.kind==='ghost_feed'?{
        ...draftShape,ghost_range:ghostRange,ghost_variance:ghostVariance,timeframe
      }:draftShape} selected={selectedDrawing} onSelect={setSelectedDrawing} orders={orders}
      onEdit={onUpdateDrawing} disabled={busy||positionLocked}/>}
    <DrawingTools strict={strict} open={toolMenu} onOpen={showToolMenu} mode={drawingMode}
      disabled={busy||!sessionId} onSelect={onDrawingMode} onTrade={onTradeShortcut}/>
    <div className="chart-drawing-tools" aria-label="Chart options">
      <button type="button" className={'chart-history-toggle'+(showClosedMarkers?' active':'')}
        aria-pressed={showClosedMarkers} aria-label="Show trade history on chart"
        title={showClosedMarkers?'Hide completed trade entry/exit markers':'Show completed trade entry/exit markers'}
        onClick={toggleClosedHistory}>
        <History/><span className="history-state">{showClosedMarkers?'On':'Off'}</span>
      </button>
      <button aria-expanded={drawingListOpen} aria-controls="chart-drawing-list"
        disabled={!sessionId} onClick={()=>{setDrawingListOpen(open=>!open);setIndicatorMenu(false);setToolMenu(false);}}>
        <Layers/><span>Drawings ({objects.length})</span>
      </button>
      <button aria-expanded={indicatorMenu} aria-controls="chart-indicators"
        onClick={()=>{setIndicatorMenu(open=>!open);setDrawingListOpen(false);setToolMenu(false);}}><ChartNoAxesCombined/>Indicators ({enabled.length})</button>
      {indicatorMenu&&<section id="chart-indicators" className="chart-drawing-list indicator-list" aria-label="Indicators">
        <header><strong>Indicators</strong><button aria-label="Close studies" onClick={()=>setIndicatorMenu(false)}><X/></button></header>
        <input autoFocus placeholder="Search studies"  aria-label="Search studies" value={query} onChange={e=>search(e.target.value)}/>
        <select value={filter} aria-label="Study filter" onChange={e=>filterBy(e.target.value)}>
          {['All','Favorites','Enabled','Referenced','Warm'].map(f=><option key={f}>{f}</option>)}
        </select>
        <div className="template-actions">
          <button onClick={()=>localStorage.setItem('crl-template',JSON.stringify({enabled,parameters}))}>Save template</button>
          <button onClick={()=>{
            const t=JSON.parse(localStorage.getItem('crl-template')||'null');
            if(t){setEnabled(t.enabled);setParameters(t.parameters)}
          }}>Load template</button>
        </div>
        {searchStudies(catalog.filter(([id])=>{
          if(filter==='Favorites'&&!stars.includes(id)||filter==='Enabled'&&!enabled.includes(id))return false;
          if(filter==='Referenced'&&(!studies[id]||studies[id].ref==='experimental'))return false;
          if(filter==='Warm'&&(!studies[id]||candles.length<=(parameters[id]?.length||20)))return false;
          return true;
        }),query,enabled).map(([id,label,kind])=><div key={id} className="indicator-entry">
          <button className="star" aria-label={'Favorite study '+label} aria-pressed={stars.includes(id)}
            onClick={()=>{const next=stars.includes(id)?stars.filter(v=>v!==id):[...stars,id];star(next);localStorage.setItem('study-stars',JSON.stringify(next))}}>
            <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" fill={stars.includes(id)?'currentColor':'none'}><path d="m12 3 3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z"/></svg>
          </button>
          {enabled.includes(id)&&<button className="study-edit" aria-label={'Configure '+label} aria-expanded={editing===id}
            onClick={()=>editStudy(editing===id?null:id)}><SlidersHorizontal/></button>}
          <label><input type="checkbox" checked={enabled.includes(id)} onChange={()=>toggleIndicator(id)}/>
          {label}<small>{kind==='pane'?'Lower pane':kind==='marker'?'Markers':'On price'}</small></label>
          {enabled.includes(id)&&editing===id&&<div className="indicator-params">{(INDICATOR_SETTINGS[id.split('#')[0]]||[]).map(
            ([key,title,base,min,max])=><label key={key} title={title}>{title}
              <input type="number" step={key==='ratio'?.0001:['deviation','minGap','threshold'].includes(key)?0.1:1}
                min={min} max={max} value={parameters[id]?.[key]??base}
                onChange={e=>updateParameter(id,key,e.target.value)}/></label>
          )}
            {rules[id]&&<div className="rule-toggle">
              <button aria-pressed={selectedRule?.id===id} onClick={()=>{
                if(selectedRule?.id===id){selectRule(null);return}
                const opts={...parameters[id],source:'close',higher:''};
                setParameters({...parameters,[id]:opts});selectRule(id,opts);
              }}>BUY / SELL · {selectedRule?.id===id?'On':'Off'}</button>
              {id==='kalman'&&<label>Kalman rule<select value={parameters[id]?.trigger||'price'}
                onChange={e=>setParameters({...parameters,[id]:{...parameters[id],trigger:e.target.value}})}>
                {Object.entries(kalmanModes).map(([value,title])=><option key={value} value={value}>{title}</option>)}
              </select></label>}
              <p>{ruleFor(id,parameters[id]).mode} · {ruleFor(id,parameters[id]).description} Uses closed chart bars and close price. One active rule at a time.</p>
              {selectedRule?.id===id&&<StrategyControls strategy={selectedRule.strategy} timeframe={timeframe}
                change={strategy=>selectRule(id,parameters[id],strategy)}/>}
            </div>}
            {kind!=='marker'&&<><input type="color" aria-label={'Line color '+label} value={parameters[id]?.color||'#7cbbff'}
              onChange={e=>setParameters({...parameters,[id]:{...parameters[id],color:e.target.value}})}/>
              <select aria-label={'Line style '+label} value={parameters[id]?.style||0} onChange={e=>updateParameter(id,'style',e.target.value)}>
                <option value="0">Solid</option><option value="1">Dotted</option><option value="2">Dashed</option>
              </select></>}
            {kind!=='marker'&&<>
              <button onClick={()=>duplicate(id)}>Add copy</button>
              <button disabled={enabled.indexOf(id)<1} onClick={()=>moveUp(id)}>Move up</button>
              <select aria-label={'Input price '+label} value={parameters[id]?.source||'close'}
                onChange={e=>setParameters({...parameters,[id]:{...parameters[id],source:e.target.value}})}>
                {['close','open','high','low'].map(source=><option key={source}>{source}</option>)}
              </select>
              <select aria-label={'Timeframe '+label} value={parameters[id]?.higher||''}
                onChange={e=>setParameters({...parameters,[id]:{...parameters[id],higher:e.target.value}})}>
                <option value="">Chart TF</option>
                {Object.keys(TF_MILLISECONDS).filter(t=>TF_MILLISECONDS[t]>TF_MILLISECONDS[timeframe]&&TF_MILLISECONDS[t]%TF_MILLISECONDS[timeframe]===0).map(t=>
                  <option value={t} key={t}>{t} closed</option>)}
              </select>
            </>}
            <button onClick={()=>setParameters({...parameters,[id]:DEFAULT_INDICATOR_OPTIONS[id.split("#")[0]]})}>Reset study</button>
          </div>}
          {studies[id]&&<small>{studies[id].category} · {studies[id].ref} · {(parameters[id]?.length||20)+1} bars · OHLCV</small>}
        </div>)}
        <p>Indicators are research aids, not validated buy/sell signals.</p>
      </section>}
      {awaitingEnd&&<span role="status">{drawingMode==='polyline'?
        polyCount+' points · Add points · Enter/double-click to finish (minimum 3) · Esc to cancel':
        'Move cursor to preview · click second point · Esc to cancel'}</span>}
      {draftShape?.kind&&<span className="draft-measure" role="status">
        {Math.abs(draftShape.end_price-draftShape.price).toFixed(3)} Δ ·
        {(100*(draftShape.end_price/draftShape.price-1)).toFixed(2)}% ·
        {Math.max(1,Math.round(Math.abs(draftShape.anchor_end-draftShape.anchor_start)/
          (TF_MILLISECONDS[timeframe]||3600000)))} bars
      </span>}
      {['rectangle','fib','ghost_feed','long_position','short_position'].includes(drawingMode)&&
        <span role="status">Drag to draw · tap to place Long/Short · Esc to cancel</span>}
      {drawingListOpen&&<section id="chart-drawing-list" className="chart-drawing-list" aria-label="Saved drawings">
        <div className="drawing-layer-controls">
          <label><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Show archived plans ({archived.size})</label>
          <label><input type="checkbox" checked={showClosedMarkers} onChange={toggleClosedHistory}/> Show trade history markers (entry + exit)</label>
        </div>
        {objects.length===0?<p>No drawings at this cursor</p>:<>
          <ul>{objects.map(d=>{
            const label=(DRAWING_TOOLS.find(tool=>tool.id===d.kind)?.label||d.kind)+' '+d.timeframe+' / '+d.price.toLocaleString();
            return <li key={d.id} className={archived.has(d.id)?'drawing-archived':''}>
              <button aria-pressed={selectedDrawing===d.id}
                onClick={()=>setSelectedDrawing(selectedDrawing===d.id?null:d.id)}>{label}</button>
              {archived.has(d.id)&&<span className="drawing-archived-label">Archived</span>}
              <button aria-label={'Visibility '+label} onClick={()=>flag(d.id,'hidden')}>{flags[d.id]?.hidden?'Show':'Hide'}</button>
              <button aria-label={'Lock '+label} onClick={()=>flag(d.id,'locked')}>{flags[d.id]?.locked?'Unlock':'Lock'}</button>
              <button disabled={busy||d.timeframe!==timeframe} aria-label={'Duplicate '+label} onClick={()=>{
                const copy={...d};delete copy.id;
                if(d.kind!=='vertical'){
                  for(const k of ['price','end_price','take_profit'])if(copy[k])copy[k]*=1.002;
                  if(copy.points)copy.points=copy.points.map(p=>({...p,price:p.price*1.002}));
                }else copy.anchor_start+=TF_MILLISECONDS[timeframe];
                onNewLine(copy);
              }}>Copy</button>
              <button aria-label={'Delete '+label} disabled={busy||flags[d.id]?.locked}
                onClick={()=>onRemoveDrawing(d.id)}>Delete</button>
            </li>;
          })}</ul>
          <button className="clear-drawings" disabled={busy||objects.some(d=>flags[d.id]?.locked)}
            onClick={()=>{if(window.confirm('Clear all drawings at this replay cursor?'))onRemoveDrawing();}}>
            Clear drawings
          </button>
        </>}
      </section>}
    </div>
    {activeIndicators.length>0&&<div className="legend" aria-label="Active studies">
      {activeIndicators.map(({id,label,kind,series,markers,bars})=>{
        const line=series?.[0],point=line?.points.at(-1);
        const value=kind==='marker'? (markers?.length||0)+' events':point?
          String(+point.value.toPrecision(6))+(point.time===candles.at(-1)?.time/1000?'':' · last valid'):
          bars+' bars · no value yet';
        return <div key={id}>
          <button title={'Edit '+label} onClick={()=>{editStudy(id);search(id);filterBy('Enabled');setIndicatorMenu(true);setDrawingListOpen(false);setToolMenu(false)}}>
            <i style={{background:parameters[id]?.color||line?.color||'#39ceb2'}}/>
            <span>{line?.label||label}</span>{selectedRule?.id===id&&<small title={ruleFor(id,parameters[id]).description+(selectedRule.strategy.markerMode==='raw'?' B = BUY, S = SELL. Closed-bar decisions, not fills.':' Simulated strategy entries and exits, not actual orders.')}>BUY / SELL · {selectedRule.strategy.markerMode==='raw'?'signals':'fills'}</small>}<b>{value}</b>
          </button>
          <button aria-label={'Remove study '+label} onClick={()=>toggleIndicator(id)}><X/></button>
        </div>
      })}
    </div>}
    <div className="drawing-color-control"  title="Default drawing color or selected drawing color">
      <button aria-label="OHLC magnet" title="Snap new anchors to nearest OHLC" aria-pressed={magnet}
        onClick={()=>{snap(!magnet);localStorage.setItem('crl-magnet',String(!magnet))}}><ToolIcon kind="magnet"/></button>
      <label><SlidersHorizontal/> <input aria-label="Drawing color"
        type="color" value={chosen?.color||drawingColor} onChange={e=>chooseColor(e.target.value)}/></label>
      {chosen?.kind==='trendline'&&<label className="trend-extend-control">Extend
        <select aria-label="Trendline extend mode" value={chosen.extend_mode||'none'}
          disabled={busy||positionLocked||chosen.locked}
          onChange={e=>onUpdateDrawing(chosen.id,{extend_mode:e.target.value})}>
          <option value="none">Segment</option><option value="left">Left</option>
          <option value="right">Right</option><option value="both">Both</option>
        </select></label>}
      {chosen&&<button onClick={()=>setSelectedDrawing(null)}>Deselect</button>}
    </div>
    {drawingMode==='ghost_feed'&&<div className="ghost-controls ghost-feed-editor">
      <strong>GHOST FEED · Draw</strong>
      <label>Avg HL % <input aria-label="Ghost avg range percent" type="number"
        min=".01" max="20" step=".05" value={ghostRange}
        onChange={e=>setGhostRange(Math.max(.01,Math.min(20,Number(e.target.value)||.01)))}/></label>
      <label>Variance % <input aria-label="Ghost feed variance percent" type="number"
        min="0" max="10" step=".05" value={ghostVariance}
        onChange={e=>setGhostVariance(Math.max(0,Math.min(10,Number(e.target.value)||0)))}/></label>
      <span>Click point 1, move cursor and click point 2. Hypothetical candles only.</span>
    </div>}
    <div className="chart-view-tools">
      <button onClick={()=>{
        const a=document.createElement('a');a.download='chart.png';a.href=chartRef.current.takeScreenshot().toDataURL();a.click();
      }} title="Save chart image" aria-label="PNG"><Camera/></button>
      <button onClick={()=>{
        const a=document.createElement('a');a.download='candles.csv';
        const cols=['time','open','high','low','close','volume','complete'];
        a.href=URL.createObjectURL(new Blob([[cols.join(','),...candles.map(c=>cols.map(k=>c[k]).join(','))].join('\n')]));
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      }} title="Export candles" aria-label="CSV"><Download/></button>
      <select aria-label="Chart type" value={type} onChange={e=>changeType(e.target.value)}>
        {Object.keys(types).map(t=><option key={t}>{t}</option>)}
      </select>
      <select aria-label="Price scale" onChange={e=>chartRef.current.priceScale('right').applyOptions({mode:+e.target.value,autoScale:true})}>
        <option value="0">Linear</option><option value="1">Log</option><option value="2">%</option>
      </select>
      <button onClick={()=>chartRef.current?.timeScale().fitContent()} title="Fit history" aria-label="Fit"><Scan/></button>
      <button onClick={reset} aria-label="Reset" title="Reset view"><RotateCcw/></button>
      <button aria-pressed={fullscreen} onClick={onToggleFullscreen} aria-label={fullscreen?'Exit fullscreen':'Fullscreen'} title='Fullscreen'>
        {fullscreen?<Minimize/>:<Maximize/>}
      </button>
    </div>
  </div>
  {count>1&&<Compare main={chartRef} mainSeries={candleSeriesRef} bars={candles} tf={timeframe} count={count}/>}
  </div>;
}

function showRecent(chart,count,padPosition) {
  if(!count)return;
  // Always reserve visible future plotting space. Panning exposes up to 80 empty slots.
  const from=Math.max(0,count-(count<150?count:140));
  const padding=chart.timeScale().width()<480?(padPosition?9:5):(padPosition?22:12);
  chart.timeScale().setVisibleLogicalRange({from,to:count-1+padding});
}

function StrategyControls({strategy,timeframe,change}){
  const s=strategyOptions(strategy);
  const update=(k,v)=>change({...s,[k]:v});
  const field=(k,label,min,max,step=1)=><label key={k}>{label}<input key={k+':'+s[k]} aria-label={'Strategy '+label}
    type="number" min={min} max={max} step={step} defaultValue={s[k]} onBlur={e=>{
      if(e.target.value!==''&&e.target.validity.valid)update(k,Number(e.target.value));
      else e.target.value=s[k];
    }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>;
  return <div className="chart-strategy-controls">
    <label>Markers<select aria-label="Strategy markers" value={s.markerMode} onChange={e=>update('markerMode',e.target.value)}>
      <option value="fills">Strategy entries / exits</option><option value="raw">Raw BUY / SELL</option>
    </select></label>
    <label>Direction<select aria-label="Strategy direction" value={s.side} onChange={e=>update('side',e.target.value)}>
      <option value="both">Long & short</option><option value="long">Long only</option><option value="short">Short only</option>
    </select></label>
    <label>Exit method<select aria-label="Strategy exit method" value={s.exitMode} onChange={e=>update('exitMode',e.target.value)}>
      <option value="opposite">Opposite signal</option><option value="time">Fixed bars</option><option value="bracket">TP / SL only</option><option value="tp-sl">TP / SL or bar limit</option>
    </select></label>
    {['time','tp-sl'].includes(s.exitMode)&&<>{field('holding','Holding period',1,200)}<small>{s.holding} × {timeframe} = {duration(s.holding,timeframe)}</small></>}
    {['bracket','tp-sl'].includes(s.exitMode)&&<>{field('stopPct','Stop loss %',.001,99,.001)}{field('targetPct','Take profit %',.001,99,.001)}</>}
    {field('feePct','Fee % per side',0,5,.001)}{field('slippagePct','Slippage % per fill',0,5,.001)}
    {field('split','In sample %',1,99)}
    <small>Simulated fills use chart history only; not actual orders. In sample is used in Research only. Press Enter or leave a number field to apply.</small>
  </div>;
}
