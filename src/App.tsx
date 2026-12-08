import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { BacktestChart } from './components/BacktestChart';
import {
  fetchMacroTicker,
  fetchPoolHistory,
  fetchPoolsForToken,
  fetchTrendingSolanaPools,
  getSavedApiKey,
  searchSolanaPools,
  setSavedApiKey,
} from './lib/coingecko';
import { downloadLpPlanPng } from './lib/exportPlan';
import {
  estimateSpotFeeApr,
  formatPct,
  formatPoolAge,
  formatUsd,
  runLpBacktest,
  shortAddr,
} from './lib/lpMath';
import {
  connectWallet,
  dexPoolUrl,
  disconnectWallet,
  solscanAccountUrl,
  type ConnectedWallet,
} from './lib/solana';
import type {
  HorizonDays,
  MacroTicker,
  OhlcvCandle,
  PoolSnapshot,
  RangeMode,
} from './types/pooledge';

const TOKEN_PRESETS = [
  { label: 'SOL', mint: 'So11111111111111111111111111111111111111112' },
  { label: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { label: 'RAY', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R' },
  { label: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { label: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
  { label: 'FARTCOIN', mint: '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump' },
  { label: 'PYTH', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3' },
];

const FEE_TIERS = [
  { label: '0.05%', val: 0.0005 },
  { label: '0.25%', val: 0.0025 },
  { label: '0.30%', val: 0.003 },
  { label: '1.00%', val: 0.01 },
];

export default function App() {
  const [activeMint, setActiveMint] = useState(TOKEN_PRESETS[0].mint);
  const [query, setQuery] = useState('');
  const [searchHits, setSearchHits] = useState<PoolSnapshot[]>([]);
  const [searching, setSearching] = useState(false);

  const [pools, setPools] = useState<PoolSnapshot[]>([]);
  const [selectedPool, setSelectedPool] = useState<PoolSnapshot | null>(null);
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [trendingPools, setTrendingPools] = useState<PoolSnapshot[]>([]);
  const [macro, setMacro] = useState<MacroTicker | null>(null);

  const [depositUsd, setDepositUsd] = useState(5000);
  const [horizonDays, setHorizonDays] = useState<HorizonDays>(14);
  const [feeRate, setFeeRate] = useState(0.0025);
  const [rangeMode, setRangeMode] = useState<RangeMode>('wide25');

  const [loadingPools, setLoadingPools] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [showApiModal, setShowApiModal] = useState(false);
  const [apiDraft, setApiDraft] = useState(() => getSavedApiKey());
  const [hasProKey, setHasProKey] = useState(() => Boolean(getSavedApiKey()));

  const loadTokenPools = useCallback(async (mint: string) => {
    setActiveMint(mint);
    setSearchHits([]);
    setLoadingPools(true);
    setErrorMsg(null);
    try {
      const list = await fetchPoolsForToken(mint);
      setPools(list);
      if (list.length > 0) {
        setSelectedPool(list[0]);
        setFeeRate(list[0].estimatedFeeRate);
      } else {
        setSelectedPool(null);
        setCandles([]);
        setErrorMsg('No active Solana liquidity pools with >= $500 TVL found for this token.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Solana pools from CoinGecko API.');
    } finally {
      setLoadingPools(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mintParam = params.get('mint');
    loadTokenPools(mintParam || TOKEN_PRESETS[0].mint);
    fetchMacroTicker().then(setMacro).catch(() => {});
    fetchTrendingSolanaPools().then(setTrendingPools).catch(() => {});
  }, [loadTokenPools]);

  useEffect(() => {
    if (!selectedPool) return;
    let canceled = false;
    setCandles([]);
    setLoadingHistory(true);
    setErrorMsg(null);
    fetchPoolHistory(selectedPool.address, horizonDays)
      .then((hist) => {
        if (!canceled) setCandles(hist);
      })
      .catch((err) => {
        if (!canceled) {
          setErrorMsg(
            err instanceof Error
              ? `Could not load historical OHLCV for ${selectedPool.name}: ${err.message}`
              : 'Failed to load pool OHLCV history.'
          );
        }
      })
      .finally(() => {
        if (!canceled) setLoadingHistory(false);
      });
    return () => {
      canceled = true;
    };
  }, [selectedPool, horizonDays]);

  const sim = useMemo(() => {
    if (!selectedPool || candles.length < 3) return null;
    return runLpBacktest(selectedPool, candles, depositUsd, horizonDays, feeRate, rangeMode);
  }, [selectedPool, candles, depositUsd, horizonDays, feeRate, rangeMode]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) {
      loadTokenPools(q);
      return;
    }
    setSearching(true);
    setErrorMsg(null);
    try {
      const hits = await searchSolanaPools(q);
      if (hits.length === 0) setErrorMsg(`No Solana pools found for "${q}".`);
      else setSearchHits(hits);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleWallet = async () => {
    setWalletErr(null);
    if (wallet) {
      await disconnectWallet();
      setWallet(null);
      return;
    }
    try {
      setWallet(await connectWallet());
    } catch (err) {
      setWalletErr(err instanceof Error ? err.message : 'Wallet connection canceled.');
    }
  };

  const handleCopyPlan = async () => {
    if (!selectedPool || !sim) return;
    const text = [
      `PoolEdge Solana LP Backtest (${sim.horizonDays}d): ${selectedPool.name} on ${selectedPool.dexName}`,
      `• Deposit: ${formatUsd(sim.depositUsd)} | Range: ${sim.rangeMode === 'full' ? 'Full Range' : `${formatUsd(sim.lowerPrice)} – ${formatUsd(sim.upperPrice)}`} | Fee Tier: ${(sim.feeRate * 100).toFixed(2)}%`,
      `• LP Value (with Est. Fees): ${formatUsd(sim.finalLpWithFeesUsd)} vs 50/50 HODL: ${formatUsd(sim.finalHodlUsd)} (Net Edge: ${formatUsd(sim.netVsHodlUsd)} / ${formatPct(sim.netVsHodlPct)})`,
      `• Est. Fees: ${formatUsd(sim.totalFeesUsd)} (${sim.annualizedFeeAprPct.toFixed(1)}% APR) | Impermanent Loss: ${formatUsd(sim.impermanentLossUsd)} (${formatPct(sim.impermanentLossPct)})`,
      `• Time in Range: ${sim.timeInRangePct.toFixed(0)}% | Realized Volatility: ${sim.annualizedVolatilityPct.toFixed(0)}%`,
      `Powered by CoinGecko API • PoolEdge`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="shell">
      {/* Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <TrendingUp size={21} />
          </div>
          <div>
            <div className="brand-title">
              PoolEdge <span className="brand-badge">Solana LP</span>
            </div>
            <div className="brand-sub">Raydium · Orca · Meteora LP Yield vs. Impermanent Loss Planner</div>
          </div>
        </div>

        <div className="top-actions">
          {macro && (
            <div className="pill mono">
              <span>SOL {formatUsd(macro.solUsd)}</span>
              <span className={macro.solChange24h >= 0 ? 'up' : 'down'}>{formatPct(macro.solChange24h)}</span>
            </div>
          )}

          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noreferrer"
            className="pill cg-pill"
          >
            <Sparkles size={13} />
            Powered by CoinGecko API
          </a>

          <button className="btn" onClick={() => setShowApiModal(true)}>
            <KeyRound size={14} />
            {hasProKey ? 'Analyst API Active' : 'API Mode: Public'}
          </button>

          <button className="btn" onClick={handleWallet}>
            <Wallet size={14} />
            {wallet ? `${wallet.providerName}: ${shortAddr(wallet.publicKey)}` : 'Connect Wallet'}
          </button>
        </div>
      </header>

      {walletErr && <div className="error-box">{walletErr}</div>}

      {/* Hero + Search */}
      <section className="hero">
        <div>
          <h1>
            Compare Solana LP Yield Against <span>Real Impermanent Loss.</span>
          </h1>
          <p>
            Compare Raydium, Orca, and Meteora pools for the same token side by side — then backtest
            fee income vs. concentrated-liquidity impermanent loss on real CoinGecko OHLCV &amp; volume history.
          </p>

          <div className="search-bar">
            <div className="search-input-wrap">
              <form className="search-form" onSubmit={handleSearch}>
                <Search size={16} color="#94A3B8" />
                <input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchHits([]);
                  }}
                  placeholder="Search Solana token symbol or paste mint address..."
                />
                <button type="submit" className="btn btn-gold" style={{ padding: '6px 12px' }} disabled={searching}>
                  {searching ? '...' : 'Compare'}
                </button>
              </form>

              {searchHits.length > 0 && (
                <div className="search-dropdown">
                  {searchHits.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="search-opt"
                      onClick={() => {
                        setQuery('');
                        loadTokenPools(p.baseMint);
                      }}
                    >
                      <div>
                        <strong>{p.baseSymbol}</strong> <span className="muted">· {p.name} ({p.dexName})</span>
                      </div>
                      <span className="mono muted">TVL {formatUsd(p.reserveUsd, true)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="chips">
              {TOKEN_PRESETS.map((t) => (
                <button
                  key={t.mint}
                  className={`chip ${activeMint === t.mint ? 'active' : ''}`}
                  onClick={() => loadTokenPools(t.mint)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {errorMsg && <div className="error-box">{errorMsg}</div>}

      {/* Main Quant Planner Grid */}
      <section className="planner-grid">
        {/* Left Controls Sidebar */}
        <aside className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, marginBottom: 16 }}>
            <Layers size={17} color="#F59E0B" /> Position Parameters
          </div>

          <div className="control-group">
            <div className="control-label">
              <span>Deposit Size (USD)</span>
              <span className="mono" style={{ color: '#F59E0B' }}>{formatUsd(depositUsd)}</span>
            </div>
            <input
              type="number"
              min={100}
              max={10000000}
              step={500}
              className="num-input mono"
              value={depositUsd}
              onChange={(e) => setDepositUsd(Math.max(100, Number(e.target.value) || 1000))}
            />
            <div className="seg-row" style={{ marginTop: 8 }}>
              {[1000, 5000, 25000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className={`seg-btn mono ${depositUsd === amt ? 'active' : ''}`}
                  onClick={() => setDepositUsd(amt)}
                >
                  ${amt.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <div className="control-label">
              <span>Backtest Window</span>
              <span>Real OHLCV</span>
            </div>
            <div className="seg-row">
              {([7, 14, 30] as HorizonDays[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`seg-btn ${horizonDays === d ? 'active' : ''}`}
                  onClick={() => setHorizonDays(d)}
                >
                  {d} Days
                </button>
              ))}
            </div>
          </div>

          <div className="control-group">
            <div className="control-label">
              <span>Liquidity Range (CLMM)</span>
              <span>Risk vs. Fee Boost</span>
            </div>
            <div className="seg-row">
              <button
                type="button"
                className={`seg-btn ${rangeMode === 'full' ? 'active' : ''}`}
                onClick={() => setRangeMode('full')}
              >
                Full (1×)
              </button>
              <button
                type="button"
                className={`seg-btn ${rangeMode === 'wide25' ? 'active' : ''}`}
                onClick={() => setRangeMode('wide25')}
              >
                ±25%
              </button>
              <button
                type="button"
                className={`seg-btn ${rangeMode === 'tight10' ? 'active' : ''}`}
                onClick={() => setRangeMode('tight10')}
              >
                ±10%
              </button>
            </div>
            {sim && sim.lowerPrice && sim.upperPrice && (
              <div className="mono muted" style={{ fontSize: 11.5, marginTop: 7 }}>
                Bounds: {formatUsd(sim.lowerPrice)} – {formatUsd(sim.upperPrice)} ({sim.effectiveMultiplier.toFixed(2)}× fee capture)
              </div>
            )}
          </div>

          <div className="control-group">
            <div className="control-label">
              <span>Pool Fee Tier</span>
              <span>Override Allowed</span>
            </div>
            <div className="seg-row four">
              {FEE_TIERS.map((ft) => (
                <button
                  key={ft.label}
                  type="button"
                  className={`seg-btn mono ${Math.abs(feeRate - ft.val) < 1e-6 ? 'active' : ''}`}
                  onClick={() => setFeeRate(ft.val)}
                >
                  {ft.label}
                </button>
              ))}
            </div>
          </div>

          <div className="assumptions-box">
            <strong>Transparent Model &amp; Risk Notes:</strong>
            <br />• Exact Uniswap v3 / CLMM &amp; constant-product IL math evaluated at every historical CoinGecko OHLCV candle.
            <br />• Fee accrual uses actual historical candle USD volume × fee tier × your pool share, earning <strong>$0</strong> whenever price exits your range (shaded red).
            <br />• Historical simulation only — past volume does not guarantee future APR.
          </div>
        </aside>

        {/* Right Simulation Output */}
        <div className="card">
          {!selectedPool || loadingPools ? (
            <div className="muted" style={{ padding: '60px 0', textAlign: 'center' }}>
              <RefreshCw size={22} style={{ marginBottom: 8 }} />
              <div>Loading live Solana liquidity pools from CoinGecko API...</div>
            </div>
          ) : loadingHistory || !sim ? (
            <div className="muted" style={{ padding: '60px 0', textAlign: 'center' }}>
              <Activity size={22} style={{ marginBottom: 8 }} />
              <div>
                Backtesting {horizonDays}-day OHLCV &amp; volume history for {selectedPool.name} ({selectedPool.dexName})...
              </div>
            </div>
          ) : (
            <>
              {/* Active Pool Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 21, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span>{selectedPool.name}</span>
                    <span className="dex-tag">{selectedPool.dexName}</span>
                    <span className="mono muted" style={{ fontSize: 13 }}>
                      TVL {formatUsd(selectedPool.reserveUsd, true)}
                    </span>
                  </div>
                  <div className="mono muted" style={{ fontSize: 12, marginTop: 3 }}>
                    Pool {shortAddr(selectedPool.address, 8, 8)} · Age {formatPoolAge(selectedPool.poolCreatedAt)} · 24h Vol {formatUsd(selectedPool.volume24h, true)}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a
                    href={dexPoolUrl(selectedPool.dexId, selectedPool.address)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-gold"
                  >
                    Open on {selectedPool.dexName.split(' ')[0]} <ArrowUpRight size={14} />
                  </a>
                  <button className="btn" onClick={handleCopyPlan}>
                    {copiedSummary ? <Check size={14} /> : <Copy size={14} />}
                    {copiedSummary ? 'Copied' : 'Copy Summary'}
                  </button>
                  <button className="btn" onClick={() => downloadLpPlanPng(selectedPool, sim)}>
                    <Download size={14} /> PNG Report
                  </button>
                </div>
              </div>

              {/* Verdict Banner */}
              <div className={`verdict-bar ${sim.verdictTone}`}>
                {sim.verdictTone === 'positive' ? <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} /> : <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />}
                <div>
                  <strong>{sim.verdictTitle}:</strong> {sim.verdictExplanation}
                </div>
              </div>

              {/* 4 Headline KPIs */}
              <div className="kpi-grid">
                <div className="kpi-card gold">
                  <div className="kpi-lbl">Final LP (With Fees)</div>
                  <div className="kpi-val mono" style={{ color: '#F59E0B' }}>{formatUsd(sim.finalLpWithFeesUsd)}</div>
                  <div className="kpi-sub mono">
                    vs {formatUsd(sim.depositUsd)} start ({formatPct(((sim.finalLpWithFeesUsd - sim.depositUsd) / sim.depositUsd) * 100)})
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-lbl">Net Edge vs. 50/50 HODL</div>
                  <div className={`kpi-val mono ${sim.netVsHodlUsd >= 0 ? 'up' : 'down'}`}>
                    {formatUsd(sim.netVsHodlUsd)}
                  </div>
                  <div className="kpi-sub mono">
                    HODL: {formatUsd(sim.finalHodlUsd)} ({formatPct(sim.netVsHodlPct)})
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-lbl">Est. Fee Income</div>
                  <div className="kpi-val mono up">{formatUsd(sim.totalFeesUsd)}</div>
                  <div className="kpi-sub mono">{sim.annualizedFeeAprPct.toFixed(1)}% annualized APR</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-lbl">Impermanent Loss</div>
                  <div className="kpi-val mono down">{formatUsd(sim.impermanentLossUsd)}</div>
                  <div className="kpi-sub mono">{formatPct(sim.impermanentLossPct)} vs HODL</div>
                </div>
              </div>

              {/* Dual-Line Backtest Chart */}
              <BacktestChart sim={sim} poolName={selectedPool.name} dexName={selectedPool.dexName} />

              {/* Risk Visibility Strip */}
              <div className="risk-strip">
                <div className="risk-pill">
                  <div className="k">Time In Range</div>
                  <div className={`v mono ${sim.timeInRangePct >= 75 ? 'up' : sim.timeInRangePct >= 45 ? '' : 'down'}`}>
                    {sim.timeInRangePct.toFixed(1)}%
                  </div>
                </div>
                <div className="risk-pill">
                  <div className="k">Realized Volatility (Ann.)</div>
                  <div className="v mono">{sim.annualizedVolatilityPct.toFixed(1)}%</div>
                </div>
                <div className="risk-pill">
                  <div className="k">LP Max Drawdown</div>
                  <div className="v mono down">-{sim.maxDrawdownPct.toFixed(1)}%</div>
                </div>
                <div className="risk-pill">
                  <div className="k">{sim.horizonDays}d Underlying Move</div>
                  <div className={`v mono ${sim.priceChangePct >= 0 ? 'up' : 'down'}`}>
                    {formatPct(sim.priceChangePct)}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Side-by-Side Same-Token Pool Comparator */}
      <div className="sec-head">
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BarChart3 size={18} color="#F59E0B" />
          Compare Same-Token Solana Pools ({pools.length}) — Click Any Row to Simulate
        </h2>
        <span className="muted" style={{ fontSize: 12.5 }}>
          Sorted by 24h Volume · Comparing Meteora, Orca &amp; Raydium efficiency
        </span>
      </div>

      <section className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Pool &amp; DEX</th>
                <th>Liquidity (TVL)</th>
                <th>24h Volume</th>
                <th>Vol / TVL Ratio</th>
                <th>Spot Est. Fee APR</th>
                <th>24h Price</th>
                <th>Age</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pools.map((p) => {
                const volTvl = p.reserveUsd > 0 ? p.volume24h / p.reserveUsd : 0;
                const spotApr = estimateSpotFeeApr(p);
                const active = selectedPool?.address === p.address;
                return (
                  <tr
                    key={p.id}
                    className={`pool-row ${active ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedPool(p);
                      setFeeRate(p.estimatedFeeRate);
                      window.scrollTo({ top: 140, behavior: 'smooth' });
                    }}
                  >
                    <td>
                      <div className="strong">{p.name}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                        <span className="dex-tag">{p.dexName}</span>
                        <a
                          href={solscanAccountUrl(p.address)}
                          target="_blank"
                          rel="noreferrer"
                          className="mono muted"
                          style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {shortAddr(p.address)} <ExternalLink size={10} />
                        </a>
                      </div>
                    </td>
                    <td className="mono strong">{formatUsd(p.reserveUsd, true)}</td>
                    <td className="mono">{formatUsd(p.volume24h, true)}</td>
                    <td className="mono" style={{ color: volTvl >= 0.5 ? '#34D399' : '#CBD5E1' }}>
                      {volTvl.toFixed(2)}×
                    </td>
                    <td className="mono strong" style={{ color: '#F59E0B' }}>
                      {spotApr.toFixed(1)}%
                    </td>
                    <td className={`mono ${p.priceChange24h >= 0 ? 'up' : 'down'}`}>
                      {formatPct(p.priceChange24h)}
                    </td>
                    <td className="muted">{formatPoolAge(p.poolCreatedAt)}</td>
                    <td>
                      <span style={{ color: active ? '#F59E0B' : '#22D3EE', fontWeight: 700 }}>
                        {active ? 'Simulating ●' : 'Simulate →'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Trending High-Yield Solana Pools Discovery */}
      {trendingPools.length > 0 && (
        <>
          <div className="sec-head">
            <h2>Live High-Activity Solana Pools (Trending on CoinGecko Onchain)</h2>
            <span className="muted" style={{ fontSize: 12.5 }}>Click any pool to load its pair comparator &amp; backtest</span>
          </div>
          <section className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Trending Pool</th>
                    <th>DEX</th>
                    <th>TVL</th>
                    <th>24h Vol</th>
                    <th>Spot Est. APR</th>
                    <th>24h Move</th>
                    <th>Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {trendingPools.slice(0, 6).map((p) => (
                    <tr
                      key={p.id}
                      className="pool-row"
                      onClick={() => {
                        if (p.baseMint) {
                          loadTokenPools(p.baseMint);
                          window.scrollTo({ top: 120, behavior: 'smooth' });
                        }
                      }}
                    >
                      <td className="strong">{p.name}</td>
                      <td><span className="dex-tag">{p.dexName}</span></td>
                      <td className="mono">{formatUsd(p.reserveUsd, true)}</td>
                      <td className="mono">{formatUsd(p.volume24h, true)}</td>
                      <td className="mono" style={{ color: '#F59E0B', fontWeight: 700 }}>
                        {estimateSpotFeeApr(p).toFixed(1)}%
                      </td>
                      <td className={`mono ${p.priceChange24h >= 0 ? 'up' : 'down'}`}>
                        {formatPct(p.priceChange24h)}
                      </td>
                      <td style={{ color: '#22D3EE', fontWeight: 700 }}>Compare →</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Footer with Mandatory CoinGecko API Attribution */}
      <footer className="footer">
        <div>
          Market &amp; Solana DEX pool data powered by{' '}
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            CoinGecko API
          </a>
          . Quantitative LP backtesting tool only — not financial advice.
        </div>
        <div>Built for CoinGecko API × Superteam Solana Long Tail Hackathon (Trading &amp; Financial Markets)</div>
      </footer>

      {/* CoinGecko Analyst/Pro API Key Modal */}
      {showApiModal && (
        <div className="modal-bg" onClick={() => setShowApiModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>CoinGecko API Configuration</h3>
            <p>
              PoolEdge runs out-of-the-box with CoinGecko’s public Solana onchain endpoints. Optionally enter a{' '}
              <strong>CoinGecko Analyst / Pro API Key</strong> (500 RPM) to route requests via{' '}
              <code>pro-api.coingecko.com/api/v3/onchain</code>. Stored strictly in browser <code>localStorage</code>.
            </p>
            <input
              type="password"
              className="num-input mono"
              style={{ marginBottom: 14, fontSize: 13 }}
              value={apiDraft}
              onChange={(e) => setApiDraft(e.target.value)}
              placeholder="CG-xxxxxxxxxxxxxxxxxxxxxxxx (leave empty for public mode)"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button className="btn" onClick={() => setShowApiModal(false)}>Cancel</button>
              <button
                className="btn btn-gold"
                onClick={() => {
                  setSavedApiKey(apiDraft);
                  setHasProKey(Boolean(apiDraft.trim()));
                  setShowApiModal(false);
                  loadTokenPools(activeMint);
                }}
              >
                Save &amp; Reload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
