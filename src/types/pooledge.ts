export interface PoolSnapshot {
  id: string;
  address: string;
  name: string;
  dexId: string;
  dexName: string;
  baseMint: string;
  baseSymbol: string;
  quoteSymbol: string;
  priceUsd: number;
  reserveUsd: number;
  volume24h: number;
  volumeH1: number;
  fdvUsd: number | null;
  priceChange24h: number;
  poolCreatedAt: string | null;
  tx24hBuys: number;
  tx24hSells: number;
  estimatedFeeRate: number; // e.g., 0.0025 = 0.25%
}

export interface OhlcvCandle {
  timestamp: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // USD volume on that candle
}

export type RangeMode = 'full' | 'wide25' | 'tight10';
export type HorizonDays = 7 | 14 | 30;

export interface SimPoint {
  timestamp: number;
  price: number;
  priceRatio: number;
  hodlValue: number;
  lpNoFeesValue: number;
  lpWithFeesValue: number;
  cumFeesUsd: number;
  ilPct: number; // negative % vs HODL
  inRange: boolean;
}

export interface SimulationResult {
  points: SimPoint[];
  depositUsd: number;
  horizonDays: HorizonDays;
  feeRate: number;
  rangeMode: RangeMode;
  lowerPrice: number | null;
  upperPrice: number | null;
  startPrice: number;
  endPrice: number;
  priceChangePct: number;
  finalHodlUsd: number;
  finalLpNoFeesUsd: number;
  finalLpWithFeesUsd: number;
  totalFeesUsd: number;
  impermanentLossUsd: number; // negative USD vs HODL
  impermanentLossPct: number;
  netVsHodlUsd: number;
  netVsHodlPct: number;
  annualizedFeeAprPct: number;
  annualizedVolatilityPct: number;
  timeInRangePct: number;
  maxDrawdownPct: number;
  effectiveMultiplier: number;
  verdictTitle: string;
  verdictTone: 'positive' | 'warning' | 'negative';
  verdictExplanation: string;
}

export interface MacroTicker {
  solUsd: number;
  solChange24h: number;
  btcUsd: number;
  btcChange24h: number;
}
