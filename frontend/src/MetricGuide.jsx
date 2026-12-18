import React from 'react';

export default function MetricGuide({unit='pp',net=true}){
  const money=unit==='USDT';
  return <details className="metric-guide">
    <summary>How to read profit, win rate and drawdown</summary>
    <dl>
      <dt>{net?'Net':'Gross'} result</dt>
      <dd>{net?'After configured costs.':'Before fees, slippage and funding.'} {money?'Closed P&L is in USDT. Open P&L is separate.':'Each trade is measured against its entry value. Returns are added without compounding. The sum is in percentage points (pp), not account growth.'}</dd>
      <dt>Win rate</dt><dd>Profitable results divided by all completed results. A flat result counts in the total.</dd>
      <dt>Average / expectancy</dt><dd>Total result divided by the number of completed results, including losses.</dd>
      <dt>Profit factor</dt><dd>Total wins divided by absolute total losses. Winning 150 and losing 100 gives 1.50. A dash means there are no losses to divide by or no data.</dd>
      <dt>Max drawdown</dt><dd>Biggest drop from a previous peak in cumulative closed results, starting at zero. {money?'A fall from +100 to +60 means a 40 USDT drawdown.':'A fall from +8 to +3 means a 5 pp drawdown.'} This excludes losses while positions are open.</dd>
    </dl>
  </details>;
}
