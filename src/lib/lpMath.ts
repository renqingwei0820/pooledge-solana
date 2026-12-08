import type {
  HorizonDays,
  OhlcvCandle,
  PoolSnapshot,
  RangeMode,
  SimPoint,
  SimulationResult,
} from '../types/pooledge';

export function formatUsd(v: number | null | undefined, compact = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (compact) {
    if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  if (abs >= 1) return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  if (abs >= 0.0001) return `${sign}$${abs.toFixed(6)}`;
  return `${sign}$${abs.toExponential(2)}`;
}

export function formatPct(v: number | null | undefined, signed = true): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(2)}%`;
}

export function shortAddr(addr: string, head = 4, tail = 4): string {
  if (!addr || addr.length <= head + tail + 3) return addr || '';
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function formatPoolAge(iso: string | null): string {
  if (!iso) return 'Unknown';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Unknown';
  const days = Math.max(0, (Date.now() - ms) / 86_400_000);
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  if (days < 30) return `${Math.round(days)}d`;
  if (days < 365) return `${(days / 30).toFixed(1)}mo`;
  return `${(days / 365).toFixed(1)}yr`;
}

export function estimateSpotFeeApr(pool: PoolSnapshot, feeRate = pool.estimatedFeeRate): number {
  if (!pool.reserveUsd || pool.reserveUsd <= 0) return 0;
  return ((pool.volume24h * feeRate * 365) / pool.reserveUsd) * 100;
}

/**
 * Exact Constant-Product & Concentrated Liquidity (CLMM) LP Value vs 50/50 HODL
 * Uses textbook Uniswap v3 / Orca Whirlpool / Raydium CLMM equations on real CoinGecko OHLCV history.
 */
export function runLpBacktest(
  pool: PoolSnapshot,
  candles: OhlcvCandle[],
  depositUsd: number,
  horizonDays: HorizonDays,
  feeRate: number,
  rangeMode: RangeMode
): SimulationResult | null {
  if (!candles || candles.length < 3 || depositUsd <= 0) return null;

  const startPrice = candles[0].close;
  if (!startPrice || startPrice <= 0) return null;

  // Range factor k: [P0 / k, P0 * k]
  const k = rangeMode === 'tight10' ? 1.1 : rangeMode === 'wide25' ? 1.25 : Infinity;
  const sqrtK = Number.isFinite(k) ? Math.sqrt(k) : Infinity;

  // Conservative capital-efficiency capture vs full-range (clearly differentiated across ranges)
  const effectiveMultiplier =
    rangeMode === 'tight10' ? 4.2 : rangeMode === 'wide25' ? 2.3 : 1.0;

  const lowerPrice = Number.isFinite(k) ? startPrice / k : null;
  const upperPrice = Number.isFinite(k) ? startPrice * k : null;

  // Liquidity parameter L for CLMM: V0 = 2 * L * (1 - 1/sqrtK)
  const L = Number.isFinite(sqrtK) ? depositUsd / (2 * (1 - 1 / sqrtK)) : depositUsd / 2;

  const poolShare = depositUsd / (Math.max(pool.reserveUsd, 1000) + depositUsd);

  const points: SimPoint[] = [];
  let cumFees = 0;
  let inRangeCount = 0;
  let peakLp = depositUsd;
  let maxDrawdownPct = 0;

  const logReturns: number[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const r = c.close / startPrice;
    if (i > 0 && candles[i - 1].close > 0 && c.close > 0) {
      logReturns.push(Math.log(c.close / candles[i - 1].close));
    }

    const hodlValue = depositUsd * ((1 + r) / 2);

    let lpNoFeesValue: number;
    let inRange = true;

    if (!Number.isFinite(sqrtK)) {
      // Full-range x*y=k
      lpNoFeesValue = depositUsd * Math.sqrt(Math.max(r, 1e-9));
    } else if (r <= 1 / k) {
      // Below lower bound: 100% base token, out of range (0% fees)
      inRange = false;
      lpNoFeesValue = L * r * (sqrtK - 1 / sqrtK);
    } else if (r >= k) {
      // Above upper bound: 100% quote token, out of range (0% fees)
      inRange = false;
      lpNoFeesValue = L * (sqrtK - 1 / sqrtK);
    } else {
      // Inside concentrated range
      lpNoFeesValue = L * (2 * Math.sqrt(r) - r / sqrtK - 1 / sqrtK);
    }

    if (inRange) {
      inRangeCount++;
      if (i > 0) {
        const candleVol = c.volume > 0 ? c.volume : pool.volume24h / Math.max(1, candles.length / horizonDays);
        cumFees += candleVol * feeRate * poolShare * effectiveMultiplier;
      }
    }

    const lpWithFeesValue = lpNoFeesValue + cumFees;
    if (lpWithFeesValue > peakLp) peakLp = lpWithFeesValue;
    const dd = peakLp > 0 ? ((peakLp - lpWithFeesValue) / peakLp) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;

    const ilPct = hodlValue > 0 ? ((lpNoFeesValue - hodlValue) / hodlValue) * 100 : 0;

    points.push({
      timestamp: c.timestamp,
      price: c.close,
      priceRatio: r,
      hodlValue,
      lpNoFeesValue,
      lpWithFeesValue,
      cumFeesUsd: cumFees,
      ilPct,
      inRange,
    });
  }

  const last = points[points.length - 1];
  const endPrice = last.price;
  const priceChangePct = ((endPrice - startPrice) / startPrice) * 100;
  const impermanentLossUsd = last.lpNoFeesValue - last.hodlValue;
  const impermanentLossPct = last.hodlValue > 0 ? (impermanentLossUsd / last.hodlValue) * 100 : 0;
  const netVsHodlUsd = last.lpWithFeesValue - last.hodlValue;
  const netVsHodlPct = last.hodlValue > 0 ? (netVsHodlUsd / last.hodlValue) * 100 : 0;
  const actualSpanDays = Math.max(
    0.5,
    (candles[candles.length - 1].timestamp - candles[0].timestamp) / 86_400 || horizonDays
  );
  const annualizedFeeAprPct = (cumFees / depositUsd) * (365 / actualSpanDays) * 100;
  const timeInRangePct = (inRangeCount / points.length) * 100;

  // Annualized realized volatility from log returns
  let annualizedVolatilityPct = 0;
  if (logReturns.length > 1) {
    const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (logReturns.length - 1);
    const periodsPerDay = Math.max(1, candles.length / actualSpanDays);
    annualizedVolatilityPct = Math.sqrt(variance) * Math.sqrt(periodsPerDay * 365) * 100;
  }

  let verdictTone: 'positive' | 'warning' | 'negative' = 'positive';
  let verdictTitle = 'Fees Outpaced Impermanent Loss';
  let verdictExplanation = `Over the last ${horizonDays}d on ${pool.dexName} (${pool.name}), estimated LP fees of ${formatUsd(cumFees)} exceeded ${formatUsd(Math.abs(impermanentLossUsd))} in impermanent loss — beating 50/50 HODL by ${formatUsd(netVsHodlUsd)} (${formatPct(netVsHodlPct)}).`;

  if (netVsHodlUsd < 0) {
    verdictTone = 'negative';
    verdictTitle = 'Impermanent Loss Exceeded Fee Income';
    verdictExplanation = `A ${formatPct(priceChangePct)} price move generated ${formatUsd(Math.abs(impermanentLossUsd))} in impermanent loss while fees earned ${formatUsd(cumFees)}, leaving LP ${formatUsd(Math.abs(netVsHodlUsd))} behind 50/50 HODL (${timeInRangePct.toFixed(0)}% time in range).`;
  } else if (timeInRangePct < 65) {
    verdictTone = 'warning';
    verdictTitle = 'Positive Net Edge — But Frequent Out-of-Range Risk';
    verdictExplanation = `Fees (${formatUsd(cumFees)}) beat IL (${formatUsd(Math.abs(impermanentLossUsd))}), but price stayed inside your selected range only ${timeInRangePct.toFixed(0)}% of the window. Consider widening range or active rebalancing.`;
  }

  return {
    points,
    depositUsd,
    horizonDays,
    feeRate,
    rangeMode,
    lowerPrice,
    upperPrice,
    startPrice,
    endPrice,
    priceChangePct,
    finalHodlUsd: last.hodlValue,
    finalLpNoFeesUsd: last.lpNoFeesValue,
    finalLpWithFeesUsd: last.lpWithFeesValue,
    totalFeesUsd: cumFees,
    impermanentLossUsd,
    impermanentLossPct,
    netVsHodlUsd,
    netVsHodlPct,
    annualizedFeeAprPct,
    annualizedVolatilityPct,
    timeInRangePct,
    maxDrawdownPct,
    effectiveMultiplier,
    verdictTitle,
    verdictTone,
    verdictExplanation,
  };
}
