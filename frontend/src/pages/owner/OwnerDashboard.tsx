import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { reportService, DateFilterParams } from '../../services/reportService';
import { DashboardSummary, DatePreset } from '../../types';
import { formatCurrency, getLocalDateString } from '../../utils/formatters';
import { BRAND_CONFIG } from '../../config/brandConfig';
import { OwnerGraphSheet } from '../../components/OwnerGraphSheet';

import {
  TrendingUp,
  ShoppingCart,
  CheckCircle2,
  DollarSign,
  AlertTriangle,
  MapPin,
  RefreshCw,
  Wallet,
  Receipt,
  Scale,
  XCircle,
  Clock,
  Calendar,
  Truck,
  Users,
  History,
  Store,
  Tag,
  CreditCard,
  ArrowRight,
  Calculator,
  Plus,
  Minus,
  Equal,
  UserCheck,
} from 'lucide-react';

export const OwnerDashboard: React.FC = () => {
  const navigate = useNavigate();

  // Date Filtering State
  const [datePreset, setDatePreset] = useState<DatePreset>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return getLocalDateString();
  });
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Data & loading state
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = async (overrideParams?: DateFilterParams) => {
    try {
      setLoading(true);
      setError(null);
      const params: DateFilterParams = overrideParams || {
        date_preset: datePreset,
        start_date: datePreset === 'custom' ? selectedDate : undefined,
        end_date: datePreset === 'custom' ? selectedDate : undefined,
        date: datePreset === 'custom' ? selectedDate : undefined,
      };
      const res = await reportService.getDashboardSummary(params);
      setData(res);
    } catch (err: unknown) {
      if (err instanceof Error) setError(err.message);
      else setError('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, [datePreset]);

  const handleApplySingleDate = (e?: React.FormEvent, dateVal?: string) => {
    if (e) e.preventDefault();
    const d = dateVal || selectedDate;
    if (!d) return;
    setDatePreset('custom');
    fetchDashboard({
      date_preset: 'custom',
      start_date: d,
      end_date: d,
      date: d,
    });
  };

  const getPeriodLabel = () => {
    switch (datePreset) {
      case 'today':
        return "TODAY'S";
      case 'yesterday':
        return "YESTERDAY'S";
      case 'this_week':
        return "THIS WEEK'S";
      case 'this_month':
        return "THIS MONTH'S";
      default:
        return 'SELECTED DATE';
    }
  };

  return (
    <div>
      {/* Top Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h2 style={{ fontSize: '1.6rem', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>
            Owner Business Intelligence
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', margin: '0.2rem 0 0' }}>
            Live wholesale operations across {BRAND_CONFIG.routes.join(', ')} routes.
          </p>
        </div>

        <button
          className="btn btn-secondary"
          onClick={() => fetchDashboard()}
          style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Date Filtering Control Bar */}
      <div
        className="card"
        style={{
          padding: '0.85rem 1.25rem',
          marginBottom: '1.5rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          borderLeft: '4px solid var(--primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 700, marginRight: '0.5rem' }}>
            <Calendar size={16} color="var(--primary)" />
            <span>DATE FILTER:</span>
          </div>

          {(['today', 'yesterday', 'this_week', 'this_month'] as DatePreset[]).map((preset) => (
            <button
              key={preset}
              className={`btn btn-sm ${datePreset === preset ? 'btn-primary' : 'btn-secondary'}`}
              style={{
                textTransform: 'capitalize',
                padding: '0.35rem 0.8rem',
                fontSize: '0.8rem',
              }}
              onClick={() => {
                setShowDatePicker(false);
                setDatePreset(preset);
              }}
            >
              {preset.replace('_', ' ')}
            </button>
          ))}

          <button
            className={`btn btn-sm ${datePreset === 'custom' || showDatePicker ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '0.35rem 0.8rem', fontSize: '0.8rem' }}
            onClick={() => setShowDatePicker(!showDatePicker)}
          >
            {datePreset === 'custom' && selectedDate ? `Date: ${selectedDate}` : 'Select Date'}
          </button>
        </div>

        {data && (
          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            Active Date: <span className="badge badge-neutral" style={{ fontSize: '0.78rem' }}>{data.date}</span>
          </span>
        )}
      </div>

      {/* Single Date Picker Drawer */}
      {showDatePicker && (
        <form
          onSubmit={(e) => handleApplySingleDate(e)}
          className="card"
          style={{
            padding: '0.9rem 1.25rem',
            marginBottom: '1.5rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.85rem',
            flexWrap: 'wrap',
            background: 'var(--bg-main)',
            border: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Select Date:</label>
            <input
              type="date"
              className="form-input"
              style={{ padding: '0.35rem 0.65rem', fontSize: '0.85rem' }}
              value={selectedDate}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedDate(val);
                if (val) {
                  handleApplySingleDate(undefined, val);
                }
              }}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary btn-sm">
            Apply Date
          </button>
        </form>
      )}

      {/* Error Display */}
      {error && (
        <div style={{ padding: '1rem', background: 'var(--danger-bg)', color: 'var(--danger)', borderRadius: 'var(--radius-md)', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertTriangle size={18} />
          <span>Error loading data: {error}</span>
        </div>
      )}

      {/* Loading state */}
      {loading && !data && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem 0' }}>
          <div className="spinner" />
        </div>
      )}

      {data && (
        <>
          {/* SECTION: TODAY'S / PERIOD'S BUSINESS SUMMARY */}
          <div style={{ marginBottom: '2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <div style={{ width: 8, height: 24, background: 'var(--primary)', borderRadius: '4px' }} />
              <h3 style={{ fontSize: '1.25rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-primary)', margin: 0 }}>
                {getPeriodLabel()} BUSINESS SUMMARY
              </h3>
              <span className="badge badge-neutral" style={{ fontSize: '0.75rem' }}>
                {data.date}
              </span>
            </div>

            {/* ═══════════════════════════════════════════════════════════════════════
                NET CALCULATION & CUMULATIVE BALANCE BOX
                Formula: (Period Collection − Total Expenses) = Total Amount  →  + Last Net Collection = Grand Total
            ═══════════════════════════════════════════════════════════════════════ */}
            <div
              className="card"
              style={{
                padding: '1.25rem 1.35rem',
                marginBottom: '1.5rem',
                background: 'linear-gradient(145deg, #ffffff 0%, #f8fafc 100%)',
                border: '1.5px solid #cbd5e1',
                borderRadius: '12px',
                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.04), 0 2px 4px -2px rgba(0, 0, 0, 0.04)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem', paddingBottom: '0.75rem', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <div style={{ width: 34, height: 34, borderRadius: '8px', background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Calculator size={18} />
                  </div>
                  <div>
                    <h4 style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0f172a', margin: 0, letterSpacing: '-0.01em' }}>
                      Net Collection & Cumulative Balance Flow
                    </h4>
                    <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
                      Formula: (Period Collection − Total Expenses) = Total Amount + Last Net Collection = Grand Total
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.2rem 0.65rem',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      border: '1px solid #bfdbfe',
                    }}
                  >
                    Active Date: {data.date}
                  </span>
                </div>
              </div>

              {/* 5-Step Calculation Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '0.85rem',
                  alignItems: 'stretch',
                }}
              >
                {/* 1. Period Collection */}
                <div
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #10b981',
                    borderRadius: '10px',
                    padding: '0.95rem 1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#047857', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        1. Period Collection
                      </span>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, background: '#ecfdf5', color: '#059669', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                        Inflow
                      </span>
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#065f46', lineHeight: 1.15 }}>
                      {formatCurrency(data.total_collected)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.72rem', marginTop: '0.65rem', paddingTop: '0.45rem', borderTop: '1px dashed #d1fae5' }}>
                    <span style={{ color: '#059669', fontWeight: 700 }}>💵 Cash: {formatCurrency(data.cash_collected)}</span>
                    <span style={{ color: '#2563eb', fontWeight: 700 }}>📱 UPI: {formatCurrency(data.upi_collected)}</span>
                  </div>
                </div>

                {/* 2. Total Expenses */}
                <div
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #ef4444',
                    borderRadius: '10px',
                    padding: '0.95rem 1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#b91c1c', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        2. Total Expenses
                      </span>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, background: '#fef2f2', color: '#dc2626', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                        − Deduct
                      </span>
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#b91c1c', lineHeight: 1.15 }}>
                      {formatCurrency(data.today_expenses || '0.00')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.72rem', marginTop: '0.65rem', paddingTop: '0.45rem', borderTop: '1px dashed #fee2e2' }}>
                    <span style={{ color: '#b91c1c', fontWeight: 700 }}>💵 Cash: {formatCurrency(data.today_cash_expenses || '0.00')}</span>
                    <span style={{ color: 'var(--primary)', fontWeight: 700 }}>📱 GPay: {formatCurrency(data.today_upi_expenses || '0.00')}</span>
                  </div>
                </div>

                {/* 3. Total Amount */}
                <div
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #f59e0b',
                    borderRadius: '10px',
                    padding: '0.95rem 1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#b45309', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        3. Total Amount
                      </span>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, background: '#fffbeb', color: '#b45309', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                        = Period Net
                      </span>
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#92400e', lineHeight: 1.15 }}>
                      {formatCurrency(data.net_collection || '0.00')}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#78350f', fontWeight: 600, marginTop: '0.65rem', paddingTop: '0.45rem', borderTop: '1px dashed #fef3c7' }}>
                    Collection − Total Expenses
                  </div>
                </div>

                {/* 4. Last Net Collection */}
                <div
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #3b82f6',
                    borderRadius: '10px',
                    padding: '0.95rem 1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        4. Last Net Collection
                      </span>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, background: '#eff6ff', color: '#2563eb', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                        + Previous
                      </span>
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#1e40af', lineHeight: 1.15 }}>
                      {formatCurrency(data.last_day_net_collection || '0.00')}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#1e3a8a', fontWeight: 600, marginTop: '0.65rem', paddingTop: '0.45rem', borderTop: '1px dashed #dbeafe' }}>
                    Previous days total net balance
                  </div>
                </div>

                {/* 5. Grand Total Net Collection */}
                <div
                  style={{
                    background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                    border: '1.5px solid #0f172a',
                    borderRadius: '10px',
                    padding: '0.95rem 1rem',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    color: '#ffffff',
                    boxShadow: '0 4px 6px -1px rgba(15, 23, 42, 0.2)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        5. Grand Total Net
                      </span>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, background: 'rgba(56, 189, 248, 0.15)', color: '#38bdf8', padding: '0.1rem 0.4rem', borderRadius: '4px', border: '1px solid rgba(56, 189, 248, 0.3)' }}>
                        = Cumulative
                      </span>
                    </div>
                    <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#ffffff', lineHeight: 1.15 }}>
                      {formatCurrency(
                        data.total_net_collection ??
                        (parseFloat(data.last_day_net_collection || '0') + parseFloat(data.net_collection || '0')).toFixed(2)
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 600, marginTop: '0.65rem', paddingTop: '0.45rem', borderTop: '1px dashed rgba(255,255,255,0.15)' }}>
                    Total Amount + Last Net Collection
                  </div>
                </div>
              </div>

              {/* Visual Formula Strip */}
              <div
                style={{
                  marginTop: '0.95rem',
                  padding: '0.65rem 0.95rem',
                  background: '#f1f5f9',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                  gap: '0.45rem',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: '#334155',
                }}
              >
                <span style={{ color: '#047857', background: '#ecfdf5', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                  {formatCurrency(data.total_collected)} (Collection)
                </span>
                <span style={{ color: '#dc2626', fontWeight: 900 }}>−</span>
                <span style={{ color: '#b91c1c', background: '#fef2f2', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                  {formatCurrency(data.today_expenses || '0.00')} (Expenses)
                </span>
                <span style={{ color: '#64748b', fontWeight: 900 }}>=</span>
                <span style={{ color: '#b45309', background: '#fffbeb', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                  {formatCurrency(data.net_collection || '0.00')} (Total Amount)
                </span>
                <span style={{ color: '#2563eb', fontWeight: 900 }}>+</span>
                <span style={{ color: '#1d4ed8', background: '#eff6ff', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                  {formatCurrency(data.last_day_net_collection || '0.00')} (Last Net Collection)
                </span>
                <span style={{ color: '#0f172a', fontWeight: 900 }}>=</span>
                <span style={{ color: '#0f172a', background: '#e2e8f0', padding: '0.15rem 0.55rem', borderRadius: '4px', border: '1px solid #cbd5e1' }}>
                  {formatCurrency(
                    data.total_net_collection ??
                    (parseFloat(data.last_day_net_collection || '0') + parseFloat(data.net_collection || '0')).toFixed(2)
                  )} (Grand Total Net Collection)
                </span>
              </div>
            </div>

            {/* KPI Cards: Orders, Sales, Collection, Last Day Net Collection, Expenses, Net Collection, Credit, Deliveries */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '1rem',
              }}
            >
              {/* 1. Today's Orders */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    {getPeriodLabel()} Orders
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fef2f2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <ShoppingCart size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>
                  {data.today_orders_count || 0}
                </p>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Created orders</span>
              </div>

              {/* 2. Today's Sales */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    {getPeriodLabel()} Sales
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fef2f2', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <TrendingUp size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: 'var(--primary-dark)', margin: 0 }}>
                  {formatCurrency(data.today_sales)}
                </p>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Billed order gross value</span>
              </div>

              {/* 3. Today's Collection */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    {getPeriodLabel()} Collection
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <DollarSign size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#059669', margin: 0 }}>
                  {formatCurrency(data.total_collected)}
                </p>
                <div style={{ display: 'flex', gap: '0.4rem', fontSize: '0.7rem', marginTop: '0.2rem' }}>
                  <span style={{ color: '#059669', fontWeight: 600 }}>Cash: {formatCurrency(data.cash_collected)}</span>
                  <span style={{ color: 'var(--primary)', fontWeight: 600 }}>UPI: {formatCurrency(data.upi_collected)}</span>
                </div>
              </div>

              {/* 4. Total Net Collection */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Total Net Collection
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <History size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#1d4ed8', margin: 0 }}>
                  {formatCurrency(
                    data.total_net_collection ??
                    (parseFloat(data.last_day_net_collection || '0') + parseFloat(data.net_collection || '0')).toFixed(2)
                  )}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.72rem', marginTop: '0.35rem', alignItems: 'center' }}>
                  <span style={{ color: '#2563eb', fontWeight: 700, background: '#eff6ff', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                    Last Day Total Net Collection: {formatCurrency(data.last_day_net_collection || '0.00')}
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 800 }}>+</span>
                  <span style={{ color: '#059669', fontWeight: 700, background: '#ecfdf5', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>
                    Today's Net: {formatCurrency(data.net_collection || '0.00')}
                  </span>
                </div>
              </div>

              {/* 5. Total Expenses */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Total Expenses
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Receipt size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#b91c1c', margin: 0 }}>
                  {formatCurrency(data.today_expenses || '0.00')}
                </p>
                <div style={{ display: 'flex', gap: '0.4rem', fontSize: '0.7rem', marginTop: '0.2rem' }}>
                  <span style={{ color: '#b91c1c', fontWeight: 600 }}>Cash: {formatCurrency(data.today_cash_expenses || '0.00')}</span>
                  <span style={{ color: 'var(--primary)', fontWeight: 600 }}>GPay: {formatCurrency(data.today_upi_expenses || '0.00')}</span>
                </div>
              </div>

              {/* 6. Net Collection (Highlighted Card) */}
              <div
                className="card"
                style={{
                  padding: '1.15rem',
                  border: '1px solid #f59e0b',
                  background: '#fffbeb',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#92400e', textTransform: 'uppercase' }}>
                    Net Collection
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fde68a', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Scale size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.6rem', fontWeight: 900, color: '#92400e', margin: 0 }}>
                  {formatCurrency(data.net_collection || '0.00')}
                </p>
                <span style={{ fontSize: '0.72rem', color: '#78350f', fontWeight: 600 }}>
                  Collection − Total Expenses
                </span>
              </div>

              {/* 7. Today's Credit */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    {getPeriodLabel()} Credit
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fef3c7', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Wallet size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#b45309', margin: 0 }}>
                  {formatCurrency(data.today_credit || '0.00')}
                </p>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Net credit extended in period</span>
              </div>

              {/* 8. Delivered Orders */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Delivered
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#ecfdf5', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <CheckCircle2 size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#047857', margin: 0 }}>
                  {data.completed_deliveries || 0}
                </p>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Successfully received</span>
              </div>

              {/* 9. Pending Deliveries */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Pending
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fffbeb', color: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Clock size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#d97706', margin: 0 }}>
                  {data.pending_deliveries || 0}
                </p>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Assigned or in-transit</span>
              </div>

              {/* 10. Not Delivered Orders */}
              <div className="card" style={{ padding: '1.15rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                    Not Delivered
                  </span>
                  <div style={{ width: 32, height: 32, borderRadius: '8px', background: '#fee2e2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <XCircle size={16} />
                  </div>
                </div>
                <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#dc2626', margin: 0 }}>
                  {data.not_delivered_count || 0}
                </p>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Shop closed or failed</span>
              </div>
            </div>
          </div>

          {/* Quick Access Actions Bar for Owner (Prompt 3 Requirement 21) */}
          <div style={{ marginBottom: '2rem' }}>
            <h4 style={{ fontSize: '0.95rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: '0.75rem', letterSpacing: '0.03em' }}>
              Owner Quick Operations
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem' }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/customers')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem' }}
              >
                <Store size={14} color="var(--primary)" />
                <span style={{ fontWeight: 600 }}>Customer Search</span>
              </button>

              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/orders')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem' }}
              >
                <ShoppingCart size={14} color="var(--primary)" />
                <span style={{ fontWeight: 600 }}>Orders & Invoices</span>
              </button>

              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/payments')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem' }}
              >
                <CreditCard size={14} color="#059669" />
                <span style={{ fontWeight: 600 }}>Payments</span>
              </button>

              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/expenses')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem' }}
              >
                <Receipt size={14} color="#dc2626" />
                <span style={{ fontWeight: 600 }}>Expenses</span>
              </button>

              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/attendance')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem' }}
              >
                <UserCheck size={14} color="#b91c1c" />
                <span style={{ fontWeight: 600 }}>Attendance & Wages</span>
              </button>

              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/activity-history')}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.6rem' }}
              >
                <History size={14} color="var(--primary)" />
                <span style={{ fontWeight: 600 }}>Activity History</span>
              </button>
            </div>
          </div>

          {/* Staff Attendance & Wages Dashboard Section */}
          <div style={{ marginBottom: '2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <UserCheck size={20} color="#b91c1c" />
                <span>Staff Attendance & Wages ({data.date})</span>
              </h3>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/owner/attendance')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700, fontSize: '0.78rem' }}
              >
                <span>Open Roll-Call Sheet</span>
                <ArrowRight size={13} />
              </button>
            </div>

            {/* Attendance & Wages KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.65rem', marginBottom: '1rem' }}>
              {/* Roll-Call Status */}
              <div className="card" style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Staff Roll-Call
                  </span>
                  <Users size={15} color="#b91c1c" />
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                  {data.staff_summary?.present_count ?? 0} / {data.staff_summary?.total_staff ?? 0}
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#059669', marginLeft: '6px' }}>Present</span>
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  <span>{data.staff_summary?.full_count ?? 0} Full</span> •{' '}
                  <span>{data.staff_summary?.half_count ?? 0} Half</span> •{' '}
                  <span style={{ color: '#dc2626', fontWeight: 700 }}>{data.staff_summary?.leave_count ?? 0} Leave</span>
                </div>
              </div>

              {/* Earned Wages */}
              <div className="card" style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Total Wages Earned
                  </span>
                  <Wallet size={15} color="#b91c1c" />
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#b91c1c' }}>
                  {formatCurrency(data.staff_summary?.total_earned ?? '0.00')}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Calculated daily wages
                </div>
              </div>

              {/* Cash Paid */}
              <div className="card" style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Cash Paid
                  </span>
                  <DollarSign size={15} color="#059669" />
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#059669' }}>
                  {formatCurrency(data.staff_summary?.total_cash_paid ?? '0.00')}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Daily cash wage payouts
                </div>
              </div>

              {/* GPay Paid */}
              <div className="card" style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    GPay Paid
                  </span>
                  <CreditCard size={15} color="var(--primary)" />
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--primary)' }}>
                  {formatCurrency(data.staff_summary?.total_gpay_paid ?? '0.00')}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  UPI / GPay payouts
                </div>
              </div>

              {/* Total Paid Today */}
              <div className="card" style={{ padding: '0.85rem 1rem', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Total Paid
                  </span>
                  <Receipt size={15} color="#d97706" />
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#d97706' }}>
                  {formatCurrency(data.staff_summary?.total_paid ?? '0.00')}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Cash + GPay combined
                </div>
              </div>

              {/* Net Due / Balance */}
              <div
                className="card"
                style={{
                  padding: '0.85rem 1rem',
                  border: '1px solid #fecaca',
                  background: '#fef2f2',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#991b1b', textTransform: 'uppercase' }}>
                    Net Wages Due
                  </span>
                  <Scale size={15} color="#dc2626" />
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#dc2626' }}>
                  {formatCurrency(data.staff_summary?.net_due ?? '0.00')}
                </div>
                <div style={{ fontSize: '0.7rem', color: '#b91c1c', fontWeight: 600, marginTop: '4px' }}>
                  Earned − Total Paid
                </div>
              </div>
            </div>

            {/* Detailed Staff Breakdown Table */}
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 36, textAlign: 'center' }}>#</th>
                    <th>Personnel / Role</th>
                    <th>Attendance Status</th>
                    <th style={{ textAlign: 'right' }}>Wages Earned</th>
                    <th style={{ textAlign: 'right' }}>Cash Paid</th>
                    <th style={{ textAlign: 'right' }}>GPay Paid</th>
                    <th style={{ textAlign: 'right' }}>Total Paid</th>
                    <th style={{ textAlign: 'right' }}>Net Due</th>
                  </tr>
                </thead>
                <tbody>
                  {data.staff_summary?.staff_breakdown && data.staff_summary.staff_breakdown.length > 0 ? (
                    data.staff_summary.staff_breakdown.map((sm, idx) => {
                      const isPresent = sm.status === 'FULL' || sm.status === 'HALF';
                      const badgeClass =
                        sm.status === 'FULL'
                          ? 'badge badge-success'
                          : sm.status === 'HALF'
                          ? 'badge badge-warning'
                          : 'badge badge-neutral';
                      const statusLabel =
                        sm.status === 'FULL'
                          ? 'Full Day'
                          : sm.status === 'HALF'
                          ? 'Half Day'
                          : 'Leave';

                      return (
                        <tr key={sm.staff_id}>
                          <td style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            {idx + 1}
                          </td>
                          <td>
                            <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{sm.full_name}</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                              {sm.designation} {sm.phone_number ? `• ${sm.phone_number}` : ''}
                            </div>
                          </td>
                          <td>
                            <span className={badgeClass}>{statusLabel}</span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: isPresent ? '#b91c1c' : 'var(--text-muted)' }}>
                            {formatCurrency(sm.earned)}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: parseFloat(sm.cash_paid || '0') > 0 ? '#059669' : 'var(--text-muted)' }}>
                            {formatCurrency(sm.cash_paid)}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: parseFloat(sm.gpay_paid || '0') > 0 ? 'var(--primary)' : 'var(--text-muted)' }}>
                            {formatCurrency(sm.gpay_paid)}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: parseFloat(sm.total_paid || '0') > 0 ? '#d97706' : 'var(--text-muted)' }}>
                            {formatCurrency(sm.total_paid)}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 800, color: parseFloat(sm.net_due || '0') > 0 ? '#dc2626' : '#059669' }}>
                            {formatCurrency(sm.net_due)}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1.5rem' }}>
                        No staff attendance records for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Route-by-Route Breakdown Table */}
          <OwnerGraphSheet data={data} />

          <div style={{ marginBottom: '2rem' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '1rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <MapPin size={20} color="var(--primary)" />
              <span>Route Operational Breakdown ({data.date})</span>
            </h3>

            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Code</th>
                    <th>Active Shops</th>
                    <th>Orders</th>
                    <th>Sales</th>
                    <th>Deliveries</th>
                    <th>Collections</th>
                    <th>Expenses</th>
                    <th>Net Handover</th>
                  </tr>
                </thead>
                <tbody>
                  {data.route_breakdown && data.route_breakdown.length > 0 ? (
                    data.route_breakdown.map((r) => (
                      <tr key={r.route_id}>
                        <td style={{ fontWeight: 700 }}>{r.route_name}</td>
                        <td>
                          <span className="badge badge-neutral">{r.route_code}</span>
                        </td>
                        <td>{r.shops_count} shops</td>
                        <td style={{ fontWeight: 600 }}>{r.today_orders_count}</td>
                        <td style={{ fontWeight: 600 }}>{formatCurrency(r.today_sales)}</td>
                        <td>
                          <span style={{ color: '#059669', fontWeight: 600 }}>{r.completed_deliveries || 0}</span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}> / {r.total_deliveries || 0}</span>
                        </td>
                        <td style={{ color: '#059669', fontWeight: 700 }}>{formatCurrency(r.today_collected)}</td>
                        <td style={{ color: '#dc2626', fontWeight: 600 }}>{formatCurrency(r.today_expenses || '0.00')}</td>
                        <td style={{ color: '#92400e', fontWeight: 800 }}>{formatCurrency(r.net_collected || '0.00')}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem' }}>
                        No route activity recorded for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
