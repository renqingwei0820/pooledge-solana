import type { HorizonDays, MacroTicker, OhlcvCandle, PoolSnapshot } from '../types/pooledge';

const KEY_STORAGE = 'pooledge_cg_api_key';
const CACHE_TTL = 90_000;
const cache = new Map<string, { ts: number; data: unknown }>();

export function getSavedApiKey(): string {
  const envKey = (import.meta.env.VITE_COINGECKO_API_KEY as string | undefined)?.trim();
  if (envKey) return envKey;
  try {
    return localStorage.getItem(KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function setSavedApiKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) localStorage.setItem(KEY_STORAGE, clean);
    else localStorage.removeItem(KEY_STORAGE);
    cache.clear();
  } catch {
    // ignore storage errors
  }
}

function onchainBase(apiKey: string): string {
  return apiKey
    ? 'https://pro-api.coingecko.com/api/v3/onchain'
    : 'https://api.geckoterminal.com/api/v2';
}

function marketBase(apiKey: string): string {
  return apiKey
    ? 'https://pro-api.coingecko.com/api/v3'
    : 'https://api.coingecko.com/api/v3';
}

async function fetchJson<T>(url: string, apiKey = '', retries = 2): Promise<T> {
  const ck = `${apiKey ? 'pro:' : 'pub:'}${url}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.data as T;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) headers['x-cg-pro-api-key'] = apiKey;

  try {
    const res = await fetch(url, { headers });
    if ((res.status === 429 || res.status >= 500) && retries > 0) {
      await new Promise((r) => setTimeout(r, (3 - retries) * 1400));
      return fetchJson<T>(url, apiKey, retries - 1);
    }
    if (!res.ok) throw new Error(`CoinGecko API ${res.status} (${res.statusText})`);

    const data = (await res.json()) as T;
    cache.set(ck, { ts: Date.now(), data });
    return data;
  } catch (err) {
    if (retries > 0 && err instanceof TypeError) {
      await new Promise((r) => setTimeout(r, (3 - retries) * 1600));
      return fetchJson<T>(url, apiKey, retries - 1);
    }
    throw err;
  }
}

function num(v: unknown, fb = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}

function inferFeeRate(poolName: string, dexId: string): number {
  const pctMatch = poolName.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const parsed = parseFloat(pctMatch[1]);
    if (parsed > 0 && parsed <= 5) return parsed / 100;
  }
  if (/orca/i.test(dexId)) return 0.003;
  if (/meteora/i.test(dexId)) return 0.0025;
  if (/raydium/i.test(dexId)) return 0.0025;
  return 0.0025;
}

function parsePool(raw: any, incMap: Map<string, any>): PoolSnapshot {
  const a = raw.attributes || {};
  const rel = raw.relationships || {};
  const dexId: string = rel.dex?.data?.id || 'solana-dex';
  const baseId: string = rel.base_token?.data?.id || '';
  const baseMint = baseId.replace(/^solana_/, '');
  const baseInc = incMap.get(baseId)?.attributes;

  const nameStr: string = a.name || 'SOL / USDC';
  const parts = nameStr.split('/').map((s: string) => s.trim());
  const baseSymbol = baseInc?.symbol || parts[0] || 'TOKEN';
  const quoteSymbol = (parts[1] || 'SOL').split(' ')[0];

  const dexName = dexId
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  return {
    id: raw.id || a.address,
    address: a.address || '',
    name: nameStr,
    dexId,
    dexName,
    baseMint,
    baseSymbol,
    quoteSymbol,
    priceUsd: num(a.base_token_price_usd ?? a.token_price_usd),
    reserveUsd: num(a.reserve_in_usd),
    volume24h: num(a.volume_usd?.h24),
    volumeH1: num(a.volume_usd?.h1),
    fdvUsd: a.fdv_usd ? num(a.fdv_usd) : null,
    priceChange24h: num(a.price_change_percentage?.h24),
    poolCreatedAt: a.pool_created_at || null,
    tx24hBuys: num(a.transactions?.h24?.buys),
    tx24hSells: num(a.transactions?.h24?.sells),
    estimatedFeeRate: inferFeeRate(nameStr, dexId),
  };
}

export async function fetchMacroTicker(): Promise<MacroTicker> {
  const key = getSavedApiKey();
  const data = await fetchJson<any>(
    `${marketBase(key)}/simple/price?ids=solana,bitcoin&vs_currencies=usd&include_24hr_change=true`,
    key
  );
  return {
    solUsd: num(data?.solana?.usd),
    solChange24h: num(data?.solana?.usd_24h_change),
    btcUsd: num(data?.bitcoin?.usd),
    btcChange24h: num(data?.bitcoin?.usd_24h_change),
  };
}

export async function fetchPoolsForToken(mint: string): Promise<PoolSnapshot[]> {
  const key = getSavedApiKey();
  const res = await fetchJson<any>(
    `${onchainBase(key)}/networks/solana/tokens/${encodeURIComponent(mint.trim())}/pools?include=base_token&page=1`,
    key
  );
  const incMap = new Map<string, any>();
  for (const item of res?.included || []) {
    if (item?.id) incMap.set(item.id, item);
  }
  return (res?.data || [])
    .map((p: any) => parsePool(p, incMap))
    .filter((p: PoolSnapshot) => {
      if (p.reserveUsd < 1000) return false;
      // Filter out anomalous spoofed-TVL pools (e.g. >$500M reported TVL with <2% daily turnover)
      if (p.reserveUsd > 500_000_000 && p.volume24h / p.reserveUsd < 0.02) return false;
      return true;
    })
    .sort((a: PoolSnapshot, b: PoolSnapshot) => b.volume24h - a.volume24h || b.reserveUsd - a.reserveUsd)
    .slice(0, 10);
}

export async function searchSolanaPools(query: string): Promise<PoolSnapshot[]> {
  const key = getSavedApiKey();
  const res = await fetchJson<any>(
    `${onchainBase(key)}/search/pools?query=${encodeURIComponent(query.trim())}&network=solana&include=base_token&page=1`,
    key
  );
  const incMap = new Map<string, any>();
  for (const item of res?.included || []) {
    if (item?.id) incMap.set(item.id, item);
  }
  return (res?.data || []).slice(0, 8).map((p: any) => parsePool(p, incMap));
}

export async function fetchPoolHistory(
  poolAddress: string,
  horizonDays: HorizonDays
): Promise<OhlcvCandle[]> {
  const key = getSavedApiKey();
  // Use 4-hour candles for 14d/30d and 1-hour candles for 7d for crisp resolution in 1 request
  const aggregate = horizonDays === 7 ? 1 : 4;
  const limit = horizonDays === 7 ? 168 : horizonDays === 14 ? 84 : 180;
  const res = await fetchJson<any>(
    `${onchainBase(key)}/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?aggregate=${aggregate}&limit=${limit}`,
    key
  );
  const list: number[][] = res?.data?.attributes?.ohlcv_list || [];
  return list
    .map((c) => ({
      timestamp: c[0],
      open: num(c[1]),
      high: num(c[2]),
      low: num(c[3]),
      close: num(c[4]),
      volume: num(c[5]),
    }))
    .filter((c) => c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchTrendingSolanaPools(): Promise<PoolSnapshot[]> {
  const key = getSavedApiKey();
  const res = await fetchJson<any>(
    `${onchainBase(key)}/networks/solana/trending_pools?include=base_token&page=1`,
    key
  );
  const incMap = new Map<string, any>();
  for (const item of res?.included || []) {
    if (item?.id) incMap.set(item.id, item);
  }
  return (res?.data || [])
    .slice(0, 10)
    .map((p: any) => parsePool(p, incMap));
}
