import {useSyncExternalStore} from 'react';
import {FIXED_RULES} from './indicators.js';
import {rules} from './tradingRules.js';
import {strategyOptions} from './strategyOptions.js';
const key='crl-signal-rule';
const listen=notify=>{
  window.addEventListener(key,notify);
  return ()=>window.removeEventListener(key,notify);
};
function read(){
  try{
    const saved=localStorage.getItem(key);
    if(saved!==null)return JSON.parse(saved);
    // Migrate a previously plotted study, but respect an explicit opt-out.
    const ids=JSON.parse(localStorage.getItem('crl-enabled-indicators')||'[]');
    const id=ids.findLast(x=>rules[x]);
    const parameters=JSON.parse(localStorage.getItem('crl-indicator-settings')||'{}')[id]||{};
    if(id&&!parameters.higher&&(!parameters.source||parameters.source==='close'))return {id,parameters};
  }catch{return null}
}
const initial=read();
let current=rules[initial?.id]?{...initial,strategy:strategyOptions(initial.strategy)}:null;
export function useSelection(){
  return useSyncExternalStore(listen,()=>current);
}
export function selectRule(id,parameters={},strategy){
  current=id?{id,parameters,strategy:strategyOptions(strategy??(current?.id===id?current.strategy:FIXED_RULES.includes(id)?{side:'long'}:undefined))}:null;
  try{localStorage.setItem(key,JSON.stringify(current))}catch{}
  window.dispatchEvent(new Event(key));
}
