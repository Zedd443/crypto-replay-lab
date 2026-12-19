"""Offline production *research* gate. No live trading, no implicit optimization."""
import argparse
import hashlib
import json
import math
import re
import subprocess
import sys
from pathlib import Path
from datetime import datetime, timezone

ROOT=Path(__file__).resolve().parents[1]
RESEARCH=ROOT/'docs/research'
INPUTS=['docs/research/protocol.json','docs/research/review_registry.json','docs/research/discovery_leads.jsonl',
        'docs/research/legacy_provenance.csv','scripts/production_research.py','scripts/production_runner.py',
        'scripts/production_engine.mjs','scripts/production_stats.py','frontend/src/signalBacktest.js',
        'frontend/src/tradingRules.js','frontend/src/indicators.js','frontend/src/studies.js',
        'frontend/src/researchDiagnostics.js','backend/funding.py','notebooks/requirements.txt',
        'docs/research/PRODUCTION_PROTOCOL.md','docs/research/negative_results.md']
FIELDS=['source','title','publication_date','market','timeframe','sample_period','original_rules','costs',
        'reported_performance','limitations','reproducibility','independent_replication','distinct_key']

def read(p):return json.loads(Path(p).read_text(encoding='utf-8'))
def digest(p):
    h=hashlib.sha256()
    with Path(p).open('rb') as f:
        for buf in iter(lambda:f.read(1<<20),b''):h.update(buf)
    return h.hexdigest()
def write(p,obj):
    p=Path(p);p.parent.mkdir(parents=True,exist_ok=True)
    tmp=p.with_suffix('.tmp');tmp.write_text(json.dumps(obj,indent=2,allow_nan=False)+'\n',encoding='utf-8');tmp.replace(p)

def registry_status(registry,protocol):
    rows=[r for r in registry if r.get('review_status')=='reviewed'
          and r.get('decision') in ('shortlist','accepted','rejected')
          and all(isinstance(r.get(k),str) and r[k].strip() for k in FIELDS)]
    if len({r['id'] for r in rows})!=len(rows):raise ValueError('Duplicate reviewed registry ID')
    if len({r['source'] for r in rows})!=len(rows):
        raise ValueError('Duplicate reviewed source; use a source-specific rule fragment or canonical record')
    accepted={r['distinct_key'] for r in rows if r['decision'] in ('shortlist','accepted')}
    return {'reviewed':len(rows),'distinct_accepted':len(accepted),'shortlisted':sum(r['decision']=='shortlist' for r in rows),
            'ready':len(rows)>=max(250,protocol['discovery']['min_reviewed']) and len(accepted)>=max(100,protocol['discovery']['min_distinct_accepted'])}

def validate_configs(p,registry):
    configs=p['configs'];by_id={c['id']:c for c in configs}
    if not configs:raise ValueError('No frozen experiment configurations')
    if len(by_id)!=len(configs):raise ValueError('Duplicate config IDs')
    if p['budget']!={'replication':23,'modification':30,'combination':15,'intraday':12} or len(configs)>80:raise ValueError('Experiment budget exceeded')
    from collections import Counter
    counts=Counter(c['category'] for c in configs);mods=Counter()
    for k,n in counts.items():
        if k not in p['budget'] or n>p['budget'][k]:raise ValueError('Category budget exceeded: '+k)
    shortlist={r['id'] for r in registry if r.get('review_status')=='reviewed' and r.get('decision')=='shortlist'}
    rules={r['Study ID'] for r in __import__('csv').DictReader((ROOT/'docs/SIGNAL_RULES.csv').open(encoding='utf-8'))}
    seen=set()
    for c in configs:
        if not re.fullmatch(r'[a-zA-Z0-9_-]+',c['id']):raise ValueError('Invalid config ID')
        if c.get('source') not in shortlist:raise ValueError('Source not reviewed/shortlisted: '+c['id'])
        if c.get('implementation')!='directional':raise ValueError('Unsupported implementation; carry, cross-sectional, score and sizing overlays are not executable yet')
        if c.get('rule') not in rules:raise ValueError('Unknown rule: '+c['id'])
        if c['tf'] not in (5,15,30,60,120,240,480,1440):raise ValueError('Unsupported timeframe')
        if (c['tf']<=30)!=(c['category']=='intraday'):raise ValueError('Intraday budget is exclusive')
        e=c['execution']
        if set(e)-{'holding','side','exitMode','stopPct','targetPct'}:raise ValueError('Execution fields must not override cost, eligibility, funding or tracking')
        if not isinstance(e.get('holding'),int) or e['holding']<1 or e.get('side') not in ('long','short','both') or e.get('exitMode') not in ('time','opposite','bracket','tp-sl'):raise ValueError('Invalid execution')
        if e['exitMode'] in ('bracket','tp-sl') and not all(isinstance(e.get(k),(int,float)) and 0<e[k]<100 for k in ('stopPct','targetPct')):raise ValueError('Invalid bracket percentages')
        if c['category']=='modification':
            parent=c.get('parent')
            if parent not in by_id or by_id[parent]['category']!='replication':raise ValueError('Modification requires declared replication parent')
            mods[parent]+=1
        if c['category']=='combination':
            if not c.get('gate') or c['gate'].get('rule') not in rules or not c.get('parent') in by_id or not c.get('component') in by_id:
                raise ValueError('Only hard-gate combination with both frozen components is supported')
            if any(by_id[c[k]]['tf']!=c['tf'] for k in ('parent','component')):raise ValueError('Combination components must have same timeframe')
            if c['rule']!=by_id[c['parent']]['rule'] or c.get('params')!=by_id[c['parent']].get('params') or c['gate']['rule']!=by_id[c['component']]['rule'] or c['gate'].get('params')!=by_id[c['component']].get('params'):raise ValueError('Gate must match frozen components')
        elif c.get('gate'):raise ValueError('Gate requires combination category')
        if not isinstance(c.get('params'),dict) or not c.get('hypothesis') or not c.get('source_deviations'):raise ValueError('Write hypothesis and original-rule deviations before testing')
        # Identical executable configs do not consume multiple independent slots.
        key=json.dumps({k:c.get(k) for k in ('implementation','tf','rule','params','execution','gate')},sort_keys=True)
        if key in seen:raise ValueError('Duplicate executable configuration')
        seen.add(key)
    if max(mods.values(),default=0)>min(3,p['max_modifications_per_parent']):raise ValueError('Too many modifications per parent')

def git(*args):
    return subprocess.check_output(['git','-C',str(ROOT),*args],text=True).strip()

def fingerprints(data,manifest):
    paths=[Path(manifest)]
    for pair in read(manifest)['assets']:
        sym=pair['pair']
        if not re.fullmatch(r'[A-Z0-9]{2,32}',sym):raise ValueError('Invalid pair')
        paths.extend(sorted((data/'futures'/sym/'1m').glob('*.parquet')))
        paths.extend(sorted((data/'funding'/sym).glob('*.csv')))
        paths.extend(sorted((data/'funding'/sym).glob('*.parquet')))
    return {str(p.resolve()):digest(p) for p in paths}

def status():
    p=read(RESEARCH/'protocol.json');r=read(RESEARCH/'review_registry.json')
    s=registry_status(r,p)
    s.update(search_leads=sum(1 for _ in (RESEARCH/'discovery_leads.jsonl').open(encoding='utf-8')),
        configured=len(p['configs']), historical_status=p['historical_status'],
        next_step='review_registry_and_shortlist' if not s['ready'] else 'declare_configs_then_freeze',
        capital_deployment='DISABLED')
    return s

def freeze(data,manifest,lock,tag):
    p=read(RESEARCH/'protocol.json');r=read(RESEARCH/'review_registry.json')
    if not registry_status(r,p)['ready']:raise ValueError('Discovery gate blocked: review >=250 sources and >=100 distinct candidates first')
    validate_configs(p,r)
    from scripts.production_runner import validate_manifest
    validate_manifest(read(manifest),p)
    files={f:digest(ROOT/f) for f in INPUTS+['docs/SIGNAL_RULES.csv']}
    for f in files:
        committed=bytes(subprocess.check_output(['git','-C',str(ROOT),'show','HEAD:'+f]))
        if hashlib.sha256(committed).hexdigest()!=files[f]:raise ValueError('Commit frozen protocol inputs first: '+f)
    if Path(lock).exists():raise ValueError('Lock already exists; never overwrite')
    rec={'tag':tag,'commit':git('rev-parse','HEAD'),'created_utc':datetime.now(timezone.utc).isoformat(),
         'inputs':files,'data':fingerprints(data,manifest),'manifest':str(Path(manifest).resolve()),'data_root':str(data.resolve())}
    rec['sha256']=hashlib.sha256(json.dumps(rec,sort_keys=True).encode()).hexdigest()
    subprocess.run(['git','-C',str(ROOT),'tag','-a',tag,'-m','Frozen research protocol '+rec['sha256']],check=True)
    write(lock,rec);return rec

def verify(lock):
    r=read(lock);h=r.pop('sha256')
    if hashlib.sha256(json.dumps(r,sort_keys=True).encode()).hexdigest()!=h:raise ValueError('Lock changed')
    if git('rev-list','-n','1',r['tag'])!=r['commit'] or h not in git('cat-file','tag',r['tag']):raise ValueError('Missing/mismatched freeze tag')
    if any(digest(ROOT/f)!=v for f,v in r['inputs'].items()):raise ValueError('Frozen source/config changed')
    if fingerprints(Path(r['data_root']),Path(r['manifest']))!=r['data']:raise ValueError('Frozen data changed')
    return r

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('action',choices=['status','freeze','run'])
    ap.add_argument('--data',type=Path,default=ROOT/'data');ap.add_argument('--manifest',type=Path,default=ROOT/'data/research_protocol/universe.json')
    ap.add_argument('--lock',type=Path,default=ROOT/'data/research_protocol/freeze.json')
    ap.add_argument('--tag',default='research-protocol-v1');ap.add_argument('--output',type=Path,default=ROOT/'data/research_protocol/results')
    a=ap.parse_args()
    if a.action=='status':print(json.dumps(status(),indent=2));return
    if a.action=='freeze':print(json.dumps(freeze(a.data,a.manifest,a.lock,a.tag),indent=2));return
    r=verify(a.lock)
    from scripts.production_runner import run
    run(read(RESEARCH/'protocol.json'),Path(r['data_root']),read(r['manifest']),a.output)
if __name__=='__main__':
    try:main()
    except (ValueError,OSError,subprocess.CalledProcessError) as e:sys.exit('BLOCKED: '+str(e))
