"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { shortTime, signed } from "@/lib/format";
import type { Row } from "./portfolio";

const H = 200;
const PAD = { l: 4, r: 64, t: 12, b: 22 };

/**
 * Cumulative P&L: a step each time one of your markets closed (settled, refunded or void), at the
 * time of its last transaction or its resolution, then today's total with open positions marked.
 */
export function PnlChart({ rows, total }: { rows: Row[]; total: number }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = useMemo(() => {
    const closed = rows
      .filter((r) => !r.open)
      // A market refunded early closed at its last transaction, not its deadline; with no transaction
      // in the history window, the deadline is the fallback. Never plot the future.
      .map((r) => ({
        ts: Math.min(Date.now() / 1000, Math.max(r.take.resolution?.resolvedAt ?? 0, r.flow.lastTs, r.flow.lastTs ? 0 : r.take.deadlineTs)),
        pnl: r.pnl,
        label: `${r.take.asset} #${r.take.id}`,
      }))
      .sort((a, b) => a.ts - b.ts);
    const first = rows.reduce((m, r) => Math.min(m, r.flow.lastTs || Infinity, r.take.createdAt), Infinity);
    const out: { ts: number; v: number; label: string }[] = [{ ts: Number.isFinite(first) ? first : Date.now() / 1000 - 3600, v: 0, label: "start" }];
    let acc = 0;
    for (const c of closed) {
      acc += c.pnl;
      out.push({ ts: c.ts, v: acc, label: `${c.label} closed` });
    }
    out.push({ ts: Math.max(Date.now() / 1000, out[out.length - 1].ts + 60), v: total, label: "now, open positions marked" });
    return out;
  }, [rows, total]);

  const g = useMemo(() => {
    const t0 = pts[0].ts;
    const t1 = pts[pts.length - 1].ts;
    const vals = pts.map((p) => p.v);
    const lo = Math.min(0, ...vals);
    const hi = Math.max(0, ...vals);
    const span = hi - lo || 1;
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0 || 1)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - (lo - span * 0.1)) / (span * 1.2)) * (H - PAD.t - PAD.b);
    // Steps: P&L only changes when a market closes.
    let d = `M${x(pts[0].ts)},${y(pts[0].v)}`;
    for (let i = 1; i < pts.length; i++) d += `H${x(pts[i].ts)}V${y(pts[i].v)}`;
    const area = `${d}V${y(0)}H${x(t0)}Z`;
    return { x, y, d, area, t0, t1 };
  }, [pts, W]);

  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const onMove = (e: React.PointerEvent) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return;
    const vx = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((p, i) => Math.abs(g.x(p.ts) - vx) < Math.abs(g.x(pts[best].ts) - vx) && (best = i));
    setHover(best);
  };

  const up = total >= 0;
  const shown = hover !== null ? pts[hover] : pts[pts.length - 1];
  return (
    <section className="card mt-6 p-4 md:p-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="label">Profit and loss</p>
          <p className={`num mt-2 text-2xl ${shown.v >= 0 ? "text-up" : "text-down"}`}>{signed(shown.v)} <span className="text-sm text-paper-3">mUSDC</span></p>
          <p className="num mt-1 text-xs text-paper-3">{hover !== null ? `${shown.label} · ${shortTime(Math.round(shown.ts))}` : "all time"}</p>
        </div>
      </div>
      <div ref={boxRef} className="mt-4">
        <svg
          ref={svgRef}
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block touch-pan-y select-none"
          role="img"
          aria-label={`Profit and loss over time, now ${signed(total)} mUSDC`}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id="pnl-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={`var(--color-${up ? "up" : "down"})`} stopOpacity={0.2} />
              <stop offset="100%" stopColor={`var(--color-${up ? "up" : "down"})`} stopOpacity={0} />
            </linearGradient>
          </defs>
          <line x1={PAD.l} x2={W - PAD.r} y1={g.y(0)} y2={g.y(0)} className="stroke-paper-3" strokeDasharray="3 4" />
          <text x={W - PAD.r + 8} y={g.y(0) + 4} className="fill-paper-3 font-mono text-[10px]">0</text>
          <path d={g.area} fill="url(#pnl-area)" />
          <path d={g.d} fill="none" strokeWidth={2} strokeLinejoin="round" className={up ? "stroke-up" : "stroke-down"} />
          <text x={W - PAD.r + 8} y={g.y(total) + 4} className={`font-mono text-[11px] ${up ? "fill-up" : "fill-down"}`}>{signed(total)}</text>
          {hover !== null && (
            <>
              <line x1={g.x(shown.ts)} x2={g.x(shown.ts)} y1={PAD.t} y2={H - PAD.b} className="stroke-paper-3" />
              <circle cx={g.x(shown.ts)} cy={g.y(shown.v)} r={4.5} className={`${shown.v >= 0 ? "fill-up" : "fill-down"} stroke-ink`} strokeWidth={2} />
            </>
          )}
          <text x={PAD.l} y={H - 6} className="fill-paper-3 font-mono text-[10px]">{shortTime(Math.round(g.t0))}</text>
          <text x={W - PAD.r} y={H - 6} textAnchor="end" className="fill-paper-3 font-mono text-[10px]">now</text>
        </svg>
      </div>
    </section>
  );
}
