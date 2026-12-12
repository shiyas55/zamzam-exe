import React, { useMemo, useRef, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, Printer, TrendingUp, PieChart, MapPin, Package } from 'lucide-react';
import { DashboardSummary } from '../types';
import { formatCurrency } from '../utils/formatters';

interface OwnerGraphSheetProps {
  data: DashboardSummary;
}

export const OwnerGraphSheet: React.FC<OwnerGraphSheetProps> = ({ data }) => {
  const [expanded, setExpanded] = useState(true);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const dailyTrend = data.daily_trend || [];
  const routeBreakdown = data.route_breakdown || [];
  const productBreakdown = data.product_breakdown || [];

  const cashCollected = parseFloat(data.cash_collected || '0') || 0;
  const upiCollected = parseFloat(data.upi_collected || '0') || 0;
  const totalCollected = cashCollected + upiCollected;
  const totalSales = parseFloat(data.today_sales || '0') || 0;
  const totalExpenses = parseFloat(data.today_expenses || '0') || 0;

  const cashPct = totalCollected > 0 ? Math.round((cashCollected / totalCollected) * 100) : 0;
  const upiPct = totalCollected > 0 ? 100 - cashPct : 0;
  const collectionRatio = totalSales > 0 ? Math.min(100, Math.round((totalCollected / totalSales) * 100)) : 0;

  const maxTrendVal = useMemo(() => {
    const vals = dailyTrend.flatMap((d) => [
      parseFloat(d.sales || '0') || 0,
      parseFloat(d.collected || '0') || 0,
      parseFloat(d.expenses || '0') || 0,
    ]);
    return Math.max(100, ...vals);
  }, [dailyTrend]);

  const maxRouteVal = useMemo(() => {
    const vals = routeBreakdown.flatMap((r) => [
      parseFloat(r.today_sales || '0') || 0,
      parseFloat(r.today_collected || '0') || 0,
    ]);
    return Math.max(100, ...vals);
  }, [routeBreakdown]);

  const maxProductRev = useMemo(() => {
    const vals = productBreakdown.map((p) => parseFloat(p.revenue || '0') || 0);
    return Math.max(100, ...vals);
  }, [productBreakdown]);

  const handlePrintGraphSheet = () => {
    if (!sheetRef.current) return;
    const oldFrame = document.getElementById('owner-graph-print-frame');
    if (oldFrame) oldFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'owner-graph-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = 'none';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      window.print();
      return;
    }

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Zamzam Business Graph Sheet - ${data.date}</title>
          <style>
            @page { size: A4 landscape; margin: 8mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #fff; }
            .no-print { display: none !important; }
          </style>
        </head>
        <body>${sheetRef.current.innerHTML}</body>
      </html>
    `);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 3000);
    }, 200);
  };

  // SVG Donut Geometry (r = 52, circumference ~ 326.7)
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const cashArc = totalCollected > 0 ? (cashCollected / totalCollected) * circumference : 0;

  return (
    <div
      className="card"
      style={{
        marginBottom: '2rem',
        padding: '1.25rem 1.35rem',
        background: '#ffffff',
        border: '1.5px solid #fecaca',
        borderRadius: '14px',
        boxShadow: '0 4px 10px -2px rgba(220, 38, 38, 0.06)',
      }}
    >
      {/* Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          paddingBottom: expanded ? '0.9rem' : 0,
          borderBottom: expanded ? '1px solid #fee2e2' : 'none',
          marginBottom: expanded ? '1.15rem' : 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: '10px',
              background: '#dc2626',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <BarChart3 size={20} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a' }}>
              Business Graph Sheet ({data.date})
            </h3>
            <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>
              Visual 7-day trend, Cash vs GPay split, Route performance &amp; Product sales charts
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={handlePrintGraphSheet}
            className="btn btn-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              background: '#fef2f2',
              color: '#b91c1c',
              border: '1px solid #fca5a5',
              fontWeight: 700,
              fontSize: '0.78rem',
              padding: '0.38rem 0.75rem',
            }}
          >
            <Printer size={14} />
            <span>Print Graph Sheet</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="btn btn-sm btn-secondary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              fontWeight: 700,
              fontSize: '0.78rem',
              padding: '0.38rem 0.75rem',
            }}
          >
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            <span>{expanded ? 'Hide Graphs' : 'Show Graphs'}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div
          ref={sheetRef}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '1.15rem',
          }}
        >
          {/* CHART 1: 7-Day Sales vs Collections Bar Graph */}
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #fee2e2',
              borderRadius: '12px',
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <TrendingUp size={16} color="#dc2626" />
                <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                  7-Day Sales vs Collections
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.72rem', fontWeight: 700 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#b91c1c' }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: '#dc2626', display: 'inline-block' }} />
                  Sales
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#475569' }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: '#fca5a5', border: '1px solid #dc2626', display: 'inline-block' }} />
                  Collected
                </span>
              </div>
            </div>

            {dailyTrend.length > 0 ? (
              <>
                <div style={{ width: '100%', overflowX: 'auto' }}>
                  <svg viewBox="0 0 420 190" style={{ width: '100%', height: '190px', display: 'block' }}>
                    {/* Grid lines */}
                    {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
                      const y = 152 - t * 124;
                      const labelVal = Math.round(maxTrendVal * t);
                      return (
                        <g key={idx}>
                          <line x1="46" y1={y} x2="412" y2={y} stroke="#f1f5f9" strokeWidth="1" />
                          <text x="40" y={y + 3} textAnchor="end" fontSize="9" fill="#94a3b8" fontWeight="600">
                            {labelVal >= 1000 ? `${(labelVal / 1000).toFixed(1)}k` : labelVal}
                          </text>
                        </g>
                      );
                    })}

                    {/* Grouped Bars */}
                    {dailyTrend.map((d, i) => {
                      const sVal = parseFloat(d.sales || '0') || 0;
                      const cVal = parseFloat(d.collected || '0') || 0;
                      const groupW = 360 / Math.max(1, dailyTrend.length);
                      const x0 = 50 + i * groupW + groupW * 0.14;
                      const barW = Math.min(18, groupW * 0.3);
                      const sH = Math.max(sVal > 0 ? 3 : 0, (sVal / maxTrendVal) * 124);
                      const cH = Math.max(cVal > 0 ? 3 : 0, (cVal / maxTrendVal) * 124);
                      const isActive = hoveredDayIdx === i;

                      return (
                        <g
                          key={d.date}
                          onMouseEnter={() => setHoveredDayIdx(i)}
                          onMouseLeave={() => setHoveredDayIdx(null)}
                          style={{ cursor: 'pointer' }}
                        >
                          {isActive && (
                            <rect
                              x={50 + i * groupW + 2}
                              y={20}
                              width={groupW - 4}
                              height={145}
                              rx={6}
                              fill="#fef2f2"
                            />
                          )}
                          <rect
                            x={x0}
                            y={152 - sH}
                            width={barW}
                            height={sH}
                            rx="3"
                            fill={isActive ? '#991b1b' : '#dc2626'}
                          />
                          <rect
                            x={x0 + barW + 3}
                            y={152 - cH}
                            width={barW}
                            height={cH}
                            rx="3"
                            fill="#fca5a5"
                            stroke="#dc2626"
                            strokeWidth="0.75"
                          />
                          <text
                            x={x0 + barW + 1.5}
                            y="170"
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight={isActive ? '800' : '600'}
                            fill={isActive ? '#b91c1c' : '#64748b'}
                          >
                            {d.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Live Hover Detail Strip */}
                {(() => {
                  const target = hoveredDayIdx !== null ? dailyTrend[hoveredDayIdx] : dailyTrend[dailyTrend.length - 1];
                  if (!target) return null;
                  return (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                        padding: '0.5rem 0.75rem',
                        borderRadius: '8px',
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        fontSize: '0.75rem',
                      }}
                    >
                      <span style={{ fontWeight: 800, color: '#991b1b' }}>{target.date} ({target.orders_count} orders)</span>
                      <span>Sales: <strong>{formatCurrency(target.sales)}</strong></span>
                      <span>Collected: <strong style={{ color: '#b91c1c' }}>{formatCurrency(target.collected)}</strong></span>
                      <span>Exp: <strong>{formatCurrency(target.expenses)}</strong></span>
                    </div>
                  );
                })()}
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8', fontSize: '0.82rem' }}>
                No trend data for this period.
              </div>
            )}
          </div>

          {/* CHART 2: Cash vs GPay Donut & Collection Ratio */}
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #fee2e2',
              borderRadius: '12px',
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <PieChart size={16} color="#dc2626" />
              <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                Payment Mode &amp; Collection Mix
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', flexWrap: 'wrap', gap: '1rem' }}>
              <svg width="136" height="136" viewBox="0 0 136 136">
                <circle cx="68" cy="68" r={radius} fill="none" stroke="#fee2e2" strokeWidth="18" />
                {totalCollected > 0 && (
                  <circle
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="18"
                    strokeDasharray={`${cashArc} ${circumference}`}
                    strokeDashoffset={circumference * 0.25}
                    transform="rotate(-90 68 68)"
                  />
                )}
                <text x="68" y="64" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748b">
                  Total Collected
                </text>
                <text x="68" y="81" textAnchor="middle" fontSize="13" fontWeight="900" fill="#b91c1c">
                  {totalCollected >= 1000 ? `₹${(totalCollected / 1000).toFixed(1)}k` : formatCurrency(totalCollected)}
                </text>
              </svg>

              <div style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ padding: '0.5rem 0.65rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700, color: '#991b1b' }}>
                    <span>● Cash ({cashPct}%)</span>
                    <span>{formatCurrency(cashCollected)}</span>
                  </div>
                </div>
                <div style={{ padding: '0.5rem 0.65rem', borderRadius: '8px', background: '#ffffff', border: '1px solid #fecaca' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                    <span>○ GPay / UPI ({upiPct}%)</span>
                    <span>{formatCurrency(upiCollected)}</span>
                  </div>
                </div>
                <div style={{ padding: '0.5rem 0.65rem', borderRadius: '8px', background: '#ffffff', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', fontWeight: 700, color: '#0f172a', marginBottom: '4px' }}>
                    <span>Collection vs Sales</span>
                    <span style={{ color: '#dc2626' }}>{collectionRatio}%</span>
                  </div>
                  <div style={{ height: 7, background: '#fee2e2', borderRadius: 99, overflow: 'hidden' }}>
                    <div style={{ width: `${collectionRatio}%`, height: '100%', background: '#dc2626', borderRadius: 99 }} />
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '4px' }}>
                    Expenses: <strong>{formatCurrency(totalExpenses)}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* CHART 3: Route Comparison Bars */}
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #fee2e2',
              borderRadius: '12px',
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.7rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <MapPin size={16} color="#dc2626" />
                <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                  Route Sales &amp; Collection Graph
                </span>
              </div>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b' }}>
                {routeBreakdown.length} Routes
              </span>
            </div>

            {routeBreakdown.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {routeBreakdown.map((r) => {
                  const rSales = parseFloat(r.today_sales || '0') || 0;
                  const rColl = parseFloat(r.today_collected || '0') || 0;
                  const sPct = Math.round((rSales / maxRouteVal) * 100);
                  const cPct = Math.round((rColl / maxRouteVal) * 100);
                  return (
                    <div key={r.route_id} style={{ fontSize: '0.75rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px', fontWeight: 700 }}>
                        <span style={{ color: '#0f172a' }}>{r.route_name} ({r.today_orders_count} ord)</span>
                        <span style={{ color: '#b91c1c' }}>
                          {formatCurrency(rSales)} / <span style={{ color: '#475569' }}>{formatCurrency(rColl)}</span>
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ height: 8, background: '#f8fafc', borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ width: `${Math.max(rSales > 0 ? 3 : 0, sPct)}%`, height: '100%', background: '#dc2626', borderRadius: 4 }} />
                        </div>
                        <div style={{ height: 6, background: '#f8fafc', borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ width: `${Math.max(rColl > 0 ? 3 : 0, cPct)}%`, height: '100%', background: '#fca5a5', border: '1px solid #dc2626', borderRadius: 4 }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '1.5rem', color: '#94a3b8', fontSize: '0.82rem' }}>
                No active routes found.
              </div>
            )}
          </div>

          {/* CHART 4: Product Sales & Volume Graph */}
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #fee2e2',
              borderRadius: '12px',
              padding: '1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.7rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Package size={16} color="#dc2626" />
                <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                  Product Sales &amp; Pieces Graph
                </span>
              </div>
              <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b' }}>
                {productBreakdown.reduce((s, p) => s + p.quantity, 0)} total pcs
              </span>
            </div>

            {productBreakdown.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {productBreakdown.map((p) => {
                  const rev = parseFloat(p.revenue || '0') || 0;
                  const pct = Math.round((rev / maxProductRev) * 100);
                  return (
                    <div key={p.product_id} style={{ fontSize: '0.75rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px', fontWeight: 700 }}>
                        <span style={{ color: '#0f172a' }}>{p.product_name}</span>
                        <span style={{ color: '#b91c1c' }}>
                          {p.quantity} pcs &bull; {formatCurrency(rev)}
                        </span>
                      </div>
                      <div style={{ height: 10, background: '#fef2f2', borderRadius: 5, overflow: 'hidden', border: '1px solid #fee2e2' }}>
                        <div style={{ width: `${Math.max(rev > 0 ? 4 : 0, pct)}%`, height: '100%', background: 'linear-gradient(90deg, #b91c1c 0%, #ef4444 100%)', borderRadius: 5 }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '1.5rem', color: '#94a3b8', fontSize: '0.82rem' }}>
                No product orders recorded for {data.date}.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
