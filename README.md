# PoolEdge — Solana LP Yield vs. Impermanent Loss Planner

> **Built for the CoinGecko API × Superteam Solana Long Tail Hackathon — Track #2: Trading & Financial Markets with CoinGecko Data**
>
> **Market & Solana DEX pool data powered by [CoinGecko API](https://www.coingecko.com/en/api).**

- **Live Demo:** https://renqingwei0820.github.io/pooledge-solana/
- **Repository:** https://github.com/renqingwei0820/pooledge-solana

---

## Why PoolEdge?

Most Solana DeFi dashboards show headline **24h Fee APR** without answering the one question liquidity providers actually care about:

> *"If I deposited \$5,000 into this Orca, Raydium CLMM, or Meteora pool over the last 7 / 14 / 30 days, would trading fees actually beat impermanent loss compared to simply holding 50/50?"*

**PoolEdge** solves this in one quant workspace:
1. **Cross-DEX Same-Token Pool Comparator:** Compare live **Orca**, **Meteora**, and **Raydium CLMM** pools for the exact same Solana token side by side — TVL, 24h volume, Vol/TVL capital turnover ratio, spot fee APR, pool age, and Solscan links, with automated filtering of spoofed-TVL anomalies.
2. **Real Historical CLMM & Full-Range LP Backtester:** Simulates **Full Range (1×)**, **±25%**, and **±10%** concentrated liquidity bounds across **7d / 14d / 30d** real CoinGecko OHLCV and volume candles, comparing **LP + Est. Fees** vs. **50/50 HODL** vs. **LP (No Fees / IL)** with explicit red out-of-range shading whenever price exits your range (earning `\$0` fees).
3. **Actionable Risk & Execution Workflow:** Shows Time-in-Range %, Realized Annualized Volatility, LP Max Drawdown, one-click deep links to open the pool on Orca / Raydium / Meteora, optional Phantom / Solflare / Backpack wallet connect, Markdown summary copy, and a 1200×630 PNG backtest report export.

---

## Screenshots

### 1. Live SOL / USDC (Orca) 14-Day CLMM Backtest (`±25%`)
![PoolEdge Planner Hero](docs/screenshots/01_planner_hero.png)

### 2. Side-by-Side Same-Token Solana Pool Comparator (Orca vs. Meteora vs. Raydium)
![PoolEdge Pool Comparator](docs/screenshots/02_pool_comparator.png)

### 3. Tight Range (`±10%`, 30-Day) Out-of-Range Risk & Impermanent Loss Visibility
![PoolEdge Tight Range Risk](docs/screenshots/03_tight_range_risk.png)

### 4. Instant Token Switching (`JUP / SOL`) & Live OHLCV Simulation
![PoolEdge JUP Switch](docs/screenshots/04_token_switch_jup.png)

---

## How CoinGecko API is Used

PoolEdge is powered end-to-end by **CoinGecko's Onchain Solana DEX API** and **CoinGecko Market Price API** (`src/lib/coingecko.ts`):

| Feature | CoinGecko Endpoint | Purpose |
| --- | --- | --- |
| Same-Token Cross-DEX Pools | `GET /networks/solana/tokens/{mint}/pools?include=base_token` | Fetches active Orca, Raydium, and Meteora pools for any Solana SPL mint, sorted by 24h trading volume with spoofed-TVL protection |
| Historical OHLCV & Volume | `GET /networks/solana/pools/{address}/ohlcv/hour?aggregate={1\|4}&limit={84\|168\|180}` | Feeds every candle's close price and USD trading volume into the deterministic CLMM IL vs. Fee accrual engine |
| Live Pool Search | `GET /search/pools?query={q}&network=solana` | Enables searching any Solana token ticker or pasting a raw SPL mint address |
| Trending Solana Pools | `GET /networks/solana/trending_pools?include=base_token` | Surfaces high-activity Solana LP opportunities for one-click inspection |
| Macro Context Ticker | `GET /simple/price?ids=solana,bitcoin&vs_currencies=usd&include_24hr_change=true` | Displays live SOL spot price & 24h move in the top bar |

### Dual-Mode API Support (Zero-Setup Public + Analyst/Pro Key)
- **Public Mode (Default):** Works immediately out of the box using CoinGecko's public onchain endpoints with 90-second in-memory caching and automatic 429/transient retry backoff.
- **Analyst / Pro API Mode:** Click **`API Mode: Public`** in the top navigation bar (or configure `VITE_COINGECKO_API_KEY` locally) to route requests to `https://pro-api.coingecko.com/api/v3/onchain` using the `x-cg-pro-api-key` header (500 RPM). Keys entered in the UI are stored strictly in browser `localStorage` and never committed or sent to any third-party server.

---

## How Solana is Used

- **Solana SPL Mint & DEX Pool Discovery:** Accepts any Solana SPL token mint address (32–44 base58 chars) alongside quick presets (`SOL`, `JUP`, `RAY`, `BONK`, `WIF`, `FARTCOIN`, `PYTH`) and compares live pools across **Raydium CLMM**, **Orca Whirlpools**, and **Meteora DLMM**.
- **Direct On-Chain Links:** Every pool links directly to its **Solscan** account page (`https://solscan.io/account/{pool}`) and native DEX interface (`orca.so`, `raydium.io`, `app.meteora.ag`).
- **Solana Wallet Connection (`src/lib/solana.ts`):** Native browser detection and one-click connect/disconnect for **Phantom**, **Solflare**, and **Backpack** wallets.

---

## Quantitative Methodology (`src/lib/lpMath.ts`)

- **50/50 HODL Benchmark:** $V_{\text{HODL}}(r) = V_0 \cdot \frac{1 + r}{2}$, where $r = P_t / P_0$.
- **Full-Range Constant Product ($x \cdot y = k$):** $V_{\text{LP}}(r) = V_0 \cdot \sqrt{r}$.
- **Concentrated Liquidity (CLMM / Uniswap v3 / Orca / Raydium) on $[P_0 / k, P_0 \cdot k]$:**
  - Inside range: $V_{\text{LP}}(r) = L \cdot \left(2\sqrt{r} - \frac{r}{\sqrt{k}} - \frac{1}{\sqrt{k}}\right)$ where $L = \frac{V_0}{2(1 - 1/\sqrt{k})}$.
  - Below lower bound ($r \le 1/k$): 100% base asset, **\$0 fee accrual** (shaded red).
  - Above upper bound ($r \ge k$): 100% quote asset, **\$0 fee accrual** (shaded red).
- **Volume-Weighted Fee Accrual:** Evaluated candle-by-candle using historical candle USD volume × fee tier × user pool share × conservative range efficiency multiplier (`1.0×` Full, `2.3×` ±25%, `4.2×` ±10%).
- **Risk Metrics:** Annualized realized volatility from log-returns, Time-in-Range %, and peak-to-trough LP Max Drawdown.

> *Disclaimer: Historical backtesting & educational analytics only — past volume and fees do not guarantee future returns.*

---

## Local Setup & Development

### Prerequisites
- Node.js 20+ and npm 10+

### Quick Start

```bash
git clone https://github.com/renqingwei0820/pooledge-solana.git
cd pooledge-solana
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. No API key is required to run locally — optionally set `VITE_COINGECKO_API_KEY` in `.env` (see `.env.example`) for CoinGecko Analyst/Pro rate limits.

### Production Build

```bash
npm run build
npm run preview
```

---

## Attribution

All Solana DEX liquidity pool snapshots, historical OHLCV candles, trading volumes, and market prices are powered by **[CoinGecko API](https://www.coingecko.com/en/api)**.
