// Run with node scripts/rules.mjs to refresh the default-rule inventory.
import {writeFileSync} from 'node:fs';
import {SIGNALS} from '../frontend/src/tradingRules.js';
import {studies} from '../frontend/src/studies.js';

const extended = new Set(Object.keys(studies));
const rows = [['Collection','Study ID','Indicator','Classification','Default trigger','Method reference'],
  ...SIGNALS.map(s=>[extended.has(s.id)?'Extended':'Base',s.id,s.label,s.mode,s.description,s.url])];
const quote = value => '"' + value.replaceAll('"','""') + '"';
writeFileSync(new URL('../docs/SIGNAL_RULES.csv',import.meta.url),rows.map(row=>row.map(quote).join(',')).join('\n')+'\n');
