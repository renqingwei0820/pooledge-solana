import type { PoolSnapshot, SimulationResult } from '../types/pooledge';
import { formatPct, formatUsd, shortAddr } from './lpMath';

export function downloadLpPlanPng(pool: PoolSnapshot, sim: SimulationResult): void {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, '#070B14');
  bg.addColorStop(1, '#10192D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);

  const accent = sim.netVsHodlUsd >= 0 ? '#F59E0B' : '#F43F5E';
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 1200, 6);

  ctx.fillStyle = '#F59E0B';
  ctx.font = 'bold 21px "Segoe UI", sans-serif';
  ctx.fillText('POOLEDGE • SOLANA LP POSITION BACKTEST REPORT', 54, 60);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '16px "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Powered by CoinGecko API', 1146, 60);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 44px "Segoe UI", sans-serif';
  ctx.fillText(`${pool.name} · ${pool.dexName}`, 54, 128);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '18px Consolas, monospace';
  ctx.fillText(
    `Pool: ${shortAddr(pool.address, 8, 8)}  |  Deposit: ${formatUsd(sim.depositUsd)}  |  Horizon: ${sim.horizonDays}d  |  Fee Tier: ${(sim.feeRate * 100).toFixed(2)}%`,
    54,
    164
  );

  const boxes = [
    { k: 'LP VALUE (WITH FEES)', v: formatUsd(sim.finalLpWithFeesUsd), c: '#F59E0B' },
    { k: '50/50 HODL VALUE', v: formatUsd(sim.finalHodlUsd), c: '#22D3EE' },
    { k: 'NET EDGE VS HODL', v: `${formatUsd(sim.netVsHodlUsd)} (${formatPct(sim.netVsHodlPct)})`, c: sim.netVsHodlUsd >= 0 ? '#34D399' : '#FB7185' },
    { k: 'EST. CUMULATIVE FEES', v: `${formatUsd(sim.totalFeesUsd)} (${sim.annualizedFeeAprPct.toFixed(1)}% APR)`, c: '#34D399' },
    { k: 'IMPERMANENT LOSS', v: `${formatUsd(sim.impermanentLossUsd)} (${formatPct(sim.impermanentLossPct)})`, c: '#FB7185' },
    { k: 'TIME IN RANGE / VOLATILITY', v: `${sim.timeInRangePct.toFixed(0)}% in range · ${sim.annualizedVolatilityPct.toFixed(0)}% σ`, c: '#E2E8F0' },
  ];

  boxes.forEach((b, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 54 + col * 372;
    const y = 212 + row * 134;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(x, y, 348, 110, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 13px "Segoe UI", sans-serif';
    ctx.fillText(b.k, x + 20, y + 36);

    ctx.fillStyle = b.c;
    ctx.font = 'bold 23px "Segoe UI", sans-serif';
    ctx.fillText(b.v.slice(0, 28), x + 20, y + 78);
  });

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '18px "Segoe UI", sans-serif';
  const note = sim.verdictExplanation.length > 116 ? sim.verdictExplanation.slice(0, 113) + '...' : sim.verdictExplanation;
  ctx.fillText(note, 54, 526);

  ctx.fillStyle = '#64748B';
  ctx.font = '14px "Segoe UI", sans-serif';
  ctx.fillText('Historical simulation using CoinGecko Onchain OHLCV & pool volume. Past volume does not guarantee future yields.', 54, 576);

  const a = document.createElement('a');
  a.download = `pooledge-${pool.baseSymbol.toLowerCase()}-${sim.horizonDays}d-plan.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
}
