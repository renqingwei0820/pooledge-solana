import { useState } from 'react';
import type { SimulationResult } from '../types/pooledge';
import { formatPct, formatUsd } from '../lib/lpMath';

interface Props {
  sim: SimulationResult;
  poolName: string;
  dexName: string;
}

export function BacktestChart({ sim, poolName, dexName }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = sim.points;
  if (pts.length < 2) return null;

  const width = 760;
  const height = 250;
  const padX = 14;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const allVals = pts.flatMap((p) => [p.hodlValue, p.lpWithFeesValue, p.lpNoFeesValue]);
  const minVal = Math.min(...allVals) * 0.992;
  const maxVal = Math.max(...allVals) * 1.008;
  const range = maxVal - minVal || 1;

  const getX = (i: number) => padX + (i / (pts.length - 1)) * plotW;
  const getY = (v: number) => padTop + (1 - (v - minVal) / range) * plotH;

  const lpLine = pts.map((p, i) => `${getX(i).toFixed(1)},${getY(p.lpWithFeesValue).toFixed(1)}`).join(' ');
  const hodlLine = pts.map((p, i) => `${getX(i).toFixed(1)},${getY(p.hodlValue).toFixed(1)}`).join(' ');
  const lpNoFeeLine = pts.map((p, i) => `${getX(i).toFixed(1)},${getY(p.lpNoFeesValue).toFixed(1)}`).join(' ');

  const active = hoverIdx !== null ? pts[hoverIdx] : pts[pts.length - 1];
  const activeDate = new Date(active.timestamp * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="chart-block">
      <div className="chart-head">
        <div>
          <div className="chart-title">
            Historical LP vs. 50/50 HODL Backtest ({sim.horizonDays}d)
          </div>
          <div className="chart-sub">
            {poolName} on {dexName} · Real CoinGecko OHLCV price &amp; volume history
          </div>
        </div>
        <div className="legend-row">
          <span className="leg-item"><i style={{ background: '#F59E0B' }} />LP + Est. Fees</span>
          <span className="leg-item"><i style={{ background: '#22D3EE' }} />50/50 HODL</span>
          <span className="leg-item"><i style={{ background: '#F43F5E', opacity: 0.7 }} />LP (No Fees / IL)</span>
        </div>
      </div>

      <div className="chart-readout mono">
        <span>{activeDate}</span>
        <span>Price: <strong>{formatUsd(active.price)}</strong></span>
        <span style={{ color: '#F59E0B' }}>LP+Fees: <strong>{formatUsd(active.lpWithFeesValue)}</strong></span>
        <span style={{ color: '#22D3EE' }}>HODL: <strong>{formatUsd(active.hodlValue)}</strong></span>
        <span style={{ color: '#F43F5E' }}>IL: <strong>{formatPct(active.ilPct)}</strong></span>
        <span>
          Status:{' '}
          <strong style={{ color: active.inRange ? '#34D399' : '#FB7185' }}>
            {active.inRange ? 'IN RANGE' : 'OUT OF RANGE (0% fee)'}
          </strong>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="backtest-svg"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const rx = ((e.clientX - rect.left) / rect.width) * width;
          const idx = Math.round(((rx - padX) / plotW) * (pts.length - 1));
          setHoverIdx(Math.max(0, Math.min(pts.length - 1, idx)));
        }}
      >
        {/* Out-of-range shaded vertical bands */}
        {pts.map((p, i) => {
          if (p.inRange) return null;
          const x = getX(i);
          const step = plotW / Math.max(1, pts.length - 1);
          return (
            <rect
              key={`oor-${p.timestamp}`}
              x={x - step / 2}
              y={padTop}
              width={Math.max(2, step)}
              height={plotH}
              fill="rgba(244, 63, 94, 0.11)"
            />
          );
        })}

        {/* Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + t * plotH;
          const labelVal = maxVal - t * range;
          return (
            <g key={t}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="4 4"
              />
              <text x={width - padX - 4} y={y - 4} textAnchor="end" fill="#64748B" fontSize="10" fontFamily="monospace">
                {formatUsd(labelVal)}
              </text>
            </g>
          );
        })}

        {/* Baseline deposit reference */}
        <line
          x1={padX}
          x2={width - padX}
          y1={getY(sim.depositUsd)}
          y2={getY(sim.depositUsd)}
          stroke="rgba(248,250,252,0.22)"
          strokeDasharray="2 3"
        />

        {/* LP No Fees (IL) */}
        <polyline
          fill="none"
          stroke="rgba(244, 63, 94, 0.65)"
          strokeWidth="1.6"
          strokeDasharray="4 3"
          points={lpNoFeeLine}
        />

        {/* 50/50 HODL */}
        <polyline
          fill="none"
          stroke="#22D3EE"
          strokeWidth="2.2"
          strokeLinejoin="round"
          points={hodlLine}
        />

        {/* LP + Fees */}
        <polyline
          fill="none"
          stroke="#F59E0B"
          strokeWidth="2.8"
          strokeLinejoin="round"
          points={lpLine}
        />

        {/* Hover cursor */}
        {hoverIdx !== null && (
          <>
            <line
              x1={getX(hoverIdx)}
              x2={getX(hoverIdx)}
              y1={padTop}
              y2={padTop + plotH}
              stroke="rgba(226,232,240,0.4)"
              strokeDasharray="3 3"
            />
            <circle cx={getX(hoverIdx)} cy={getY(active.lpWithFeesValue)} r="4.5" fill="#F59E0B" stroke="#080D1A" strokeWidth="2" />
            <circle cx={getX(hoverIdx)} cy={getY(active.hodlValue)} r="4" fill="#22D3EE" stroke="#080D1A" strokeWidth="2" />
          </>
        )}
      </svg>
    </div>
  );
}
