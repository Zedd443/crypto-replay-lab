"""Summaries of predeclared comparisons. Never feed the final period into tuning."""
from pathlib import Path
import json
import pandas as pd

KEYS = ['indicator', 'minutes', 'exitMode', 'holding']


def paired(frame, passed):
    metric='stress_marked_pp' if 'stress_marked_pp' in frame else 'stress_pp'
    scored = frame.assign(ok=passed, profitable=frame[metric].gt(0),stress_pp=frame[metric])
    scored['stress_pp']=scored.stress_pp.where(scored.n.gt(0))
    def stage(name):
        return scored.loc[scored.stage == name, KEYS + ['pair','ok','profitable','stress_pp','n']]
    both = stage('val').merge(stage('final'), on=KEYS+['pair'], validate='one_to_one',
                              suffixes=('_val','_final'))
    both['repeat'] = both.ok_val & both.ok_final
    both['profitable_twice'] = both.profitable_val & both.profitable_final
    both['traded_twice']=both.n_val.gt(0) & both.n_final.gt(0)
    summary = both.groupby(KEYS).agg(
        pairs=('pair','size'), traded_both=('traded_twice','sum'), positive_twice=('profitable_twice','sum'),
        passed_validation=('ok_val','sum'), passed_both=('repeat','sum'),
        median_validation_pp=('stress_pp_val','median'),
        median_final_pp=('stress_pp_final','median')).reset_index()
    # Order by validation alone. Never use the final return for ranking.
    summary = summary.sort_values(['passed_validation','median_validation_pp'],ascending=False)
    return both,summary


def write_reports(root, audit, bench, final, max_dd, max_equity_dd=80):
    root=Path(root)
    panels=[]
    presets=[]
    def export(r,kind,start,end,passed):
        presets.append(dict(pair=r.pair,indicator=r.indicator,minutes=int(r.minutes),
            parameters=json.loads(r.parameters),side=r.side,exitMode=r.exitMode,holding=int(r.holding),
            feePct=float(r.feePct),slippagePct=float(r.slippagePct),stopPct=float(r.stopPct),targetPct=float(r.targetPct),
            start=pd.Timestamp(start).date().isoformat(),
            through=(pd.Timestamp(end)-pd.Timedelta(days=1)).date().isoformat(),
            n=int(r.n),net_pp=float(r.net_pp),stress_pp=float(r.stress_pp),
            kind=kind,passed=bool(passed),warmup=int(getattr(r,"warmup",0)),funding=hasattr(r,"funding_complete")))
    if len(final):
        for r in final.sort_values(['passed_validation','validation_stress_marked_pp' if 'validation_stress_marked_pp' in final else 'validation_stress_pp'],ascending=False).itertuples():
            export(r,'Optimizer',r.final_start,r.end_exclusive,r.passed_final)
    for name,frame in [('benchmark',bench),('audit',audit)]:
        if not len(frame):
            continue
        if name=='benchmark':
            passed=frame.positive_and_ahead & frame.enough_trades & frame.stress_dd_pp.le(max_dd)
            if 'stress_adverse_dd_pct' in frame:passed &= frame.stress_adverse_dd_pct.le(max_equity_dd)
        else:
            passed=frame.passed
        both,summary=paired(frame,passed)
        summary.to_csv(root/f'{name}_repeatability.csv',index=False)
        both.to_csv(root/f'{name}_by_pair.csv',index=False)
        if name=='audit':
            frame.to_csv(root/'audit_116.csv',index=False)
        panels.append((f'{name.title()} · same markets in validation and final',summary))
        matches=frame[frame.stage=='final'].merge(both[KEYS+['pair','repeat','ok_val']],on=KEYS+['pair'])
        for r in matches.sort_values(['ok_val','pair'],ascending=[False,True]).itertuples():
            if name=='benchmark' or r.ok_val:
                export(r,name.title(),r.start_utc,r.end_exclusive,r.repeat)
    # Retain diagnostics, including failures, with explicit status and test period.
    (root/'research_presets.json').write_text(json.dumps(
        dict(version=1,run=root.name,candidates=presets),allow_nan=False,ensure_ascii=False),encoding='utf-8')
    return panels
