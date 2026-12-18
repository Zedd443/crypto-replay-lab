import {TF_MILLISECONDS} from './ghostScenario.js';

export function duration(bars,tf){
  const minutes=TF_MILLISECONDS[tf]*bars/60000;
  if(!Number.isFinite(minutes)||minutes<=0)return '—';
  return [[Math.floor(minutes/1440),'d'],[Math.floor(minutes/60)%24,'h'],[minutes%60,'m']]
    .filter(([value])=>value).map(([value,unit])=>value+unit).join(' ');
}
