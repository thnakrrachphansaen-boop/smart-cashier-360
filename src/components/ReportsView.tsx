import React, { useMemo, useState } from 'react';
import { Calendar, Download, FileImage, FileText, TrendingUp } from 'lucide-react';
import { AppSettings, TransactionRecord } from '../types/cashier';
import { formatTHB, roundMoney } from '../utils/calculatorEngine';
import {
  downloadReportJPG,
  downloadReportPDF,
  downloadReportPNG,
  exportReportSummaryToCSV,
  formatPaymentMethodThai,
  formatThaiDateTime,
  ReportSummaryExport,
} from '../utils/exportUtils';
import { formatPromptPayDisplay } from '../utils/promptPay';

interface ReportsViewProps {
  transactions: TransactionRecord[];
  settings: AppSettings;
}

type DatePreset = 'today' | '7days' | 'month' | 'custom' | 'all';

export const ReportsView: React.FC<ReportsViewProps> = ({ transactions, settings }) => {
  const [preset, setPreset] = useState<DatePreset>('today');
  const [customDate, setCustomDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string>('');

  const todayStr = new Date().toLocaleDateString('en-CA');

  const filteredTransactions = useMemo(() => {
    const now = new Date();
    return transactions.filter((tx) => {
      const d = new Date(tx.createdAt);
      const dStr = d.toLocaleDateString('en-CA');
      if (preset === 'today') return dStr === todayStr;
      if (preset === 'custom') return dStr === customDate;
      if (preset === '7days') {
        const diff = (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
        return diff <= 7 && diff >= -1;
      }
      if (preset === 'month') {
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }
      return true;
    });
  }, [transactions, preset, customDate, todayStr]);

  const metrics = useMemo(() => {
    let subtotalBeforeDiscountTotal = 0;
    let totalRevenue = 0;
    let cashTotal = 0;
    let qrTotal = 0;
    let mixedTotal = 0;
    let discountTotal = 0;
    let vatTotal = 0;

    for (const tx of filteredTransactions) {
      subtotalBeforeDiscountTotal += tx.subtotalBeforeDiscount;
      totalRevenue += tx.netTotal;
      discountTotal += tx.discountAmount;
      vatTotal += tx.vatAmount;
      if (tx.paymentMethod === 'cash') cashTotal += tx.netTotal;
      else if (tx.paymentMethod === 'qr') qrTotal += tx.netTotal;
      else mixedTotal += tx.netTotal;
    }

    const count = filteredTransactions.length;
    return {
      subtotalBeforeDiscountTotal: roundMoney(subtotalBeforeDiscountTotal),
      totalRevenue: roundMoney(totalRevenue),
      count,
      averagePerBill: count > 0 ? roundMoney(totalRevenue / count) : 0,
      cashTotal: roundMoney(cashTotal),
      qrTotal: roundMoney(qrTotal),
      mixedTotal: roundMoney(mixedTotal),
      discountTotal: roundMoney(discountTotal),
      vatTotal: roundMoney(vatTotal),
    };
  }, [filteredTransactions]);

  // Complete daily summary sorted ascending
  const dailyRowsAll = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        count: number;
        cashTotal: number;
        qrTotal: number;
        mixedTotal: number;
        total: number;
      }
    >();
    for (const tx of filteredTransactions) {
      const d = new Date(tx.createdAt);
      const key = d.toLocaleDateString('en-CA');
      const label = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' }).format(d);
      const existing = map.get(key) || {
        key,
        label,
        count: 0,
        cashTotal: 0,
        qrTotal: 0,
        mixedTotal: 0,
        total: 0,
      };
      existing.total = roundMoney(existing.total + tx.netTotal);
      existing.count += 1;
      if (tx.paymentMethod === 'cash') existing.cashTotal = roundMoney(existing.cashTotal + tx.netTotal);
      else if (tx.paymentMethod === 'qr') existing.qrTotal = roundMoney(existing.qrTotal + tx.netTotal);
      else existing.mixedTotal = roundMoney(existing.mixedTotal + tx.netTotal);
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [filteredTransactions]);

  // Daily chart data (latest 14 days ascending)
  const dailySeries = useMemo(() => dailyRowsAll.slice(-14), [dailyRowsAll]);

  const maxDaily = useMemo(
    () => Math.max(1, ...dailySeries.map((d) => d.total)),
    [dailySeries]
  );

  // Payment channel proportions for Donut Chart
  const donutSegments = useMemo(() => {
    const sum = metrics.cashTotal + metrics.qrTotal + metrics.mixedTotal;
    if (sum <= 0) return [];
    const items = [
      { key: 'cash', label: 'เงินสด', value: metrics.cashTotal, color: '#10B981' },
      { key: 'qr', label: 'QR PromptPay', value: metrics.qrTotal, color: '#2563EB' },
      { key: 'mixed', label: 'เงินสด + QR', value: metrics.mixedTotal, color: '#F59E0B' },
    ].filter((i) => i.value > 0);

    const r = 42;
    const circumference = 2 * Math.PI * r;
    let offset = 0;

    return items.map((item) => {
      const pct = item.value / sum;
      const dash = pct * circumference;
      const seg = {
        ...item,
        pct: Math.round(pct * 100),
        dasharray: `${dash} ${circumference - dash}`,
        dashoffset: -offset,
      };
      offset += dash;
      return seg;
    });
  }, [metrics]);

  const periodLabel = useMemo(() => {
    if (preset === 'today') return 'วันนี้';
    if (preset === '7days') return '7 วันล่าสุด';
    if (preset === 'month') return 'เดือนนี้';
    if (preset === 'custom') return `วันที่ ${customDate}`;
    return 'ทั้งหมด';
  }, [preset, customDate]);

  const referenceCode = useMemo(() => {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `RPT-${stamp}-${String(metrics.count).padStart(3, '0')}`;
  }, [metrics.count]);

  const notifyExport = (msg: string) => {
    setExportMsg(msg);
    setTimeout(() => setExportMsg(''), 3000);
  };

  const buildExportPayload = (): ReportSummaryExport => ({
    referenceCode,
    generatedAt: new Date().toISOString(),
    periodLabel,
    shopName: settings.shopName,
    promptPayNumber: settings.promptPayNumber,
    ...metrics,
    dailyRows: [...dailyRowsAll].reverse().map((d) => ({
      dateLabel: d.label,
      count: d.count,
      cashTotal: d.cashTotal,
      qrTotal: d.qrTotal,
      mixedTotal: d.mixedTotal,
      total: d.total,
    })),
    transactions: filteredTransactions,
  });

  const handleExportPDF = () => {
    try {
      downloadReportPDF(buildExportPayload());
      notifyExport('ส่งออกรายงานสรุปยอดเป็นไฟล์ PDF แล้ว');
    } catch {
      notifyExport('ไม่สามารถสร้างไฟล์ PDF ได้');
    }
  };

  const handleExportPNG = async () => {
    try {
      await downloadReportPNG(buildExportPayload());
      notifyExport('ส่งออกรายงานสรุปยอดเป็นรูปภาพ PNG แล้ว');
    } catch {
      notifyExport('ไม่สามารถสร้างไฟล์ PNG ได้');
    }
  };

  const handleExportJPG = async () => {
    try {
      await downloadReportJPG(buildExportPayload());
      notifyExport('ส่งออกรายงานสรุปยอดเป็นรูปภาพ JPG แล้ว');
    } catch {
      notifyExport('ไม่สามารถสร้างไฟล์ JPG ได้');
    }
  };

  const handleExportCSV = () => {
    try {
      exportReportSummaryToCSV(buildExportPayload());
      notifyExport('ส่งออกรายงานสรุปยอดเป็นไฟล์ CSV แล้ว');
    } catch {
      notifyExport('ไม่สามารถสร้างไฟล์ CSV ได้');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Export Toolbar (PDF, PNG, JPG, CSV) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">รายงานสรุปยอด</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ช่วงข้อมูล: {periodLabel} · {metrics.count} รายการ · อ้างอิง {referenceCode}
          </p>
        </div>

        <div className="grid grid-cols-4 sm:flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleExportPDF}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-500 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPNG()}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap"
          >
            <FileImage className="h-3.5 w-3.5 shrink-0" />
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportJPG()}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
          >
            <FileImage className="h-3.5 w-3.5 shrink-0" />
            <span>JPG</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:opacity-90 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {exportMsg && (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"
        >
          {exportMsg}
        </div>
      )}

      {/* Date Filter Selector */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
        <div className="grid grid-cols-5 gap-1.5">
          {[
            { id: 'today', label: 'วันนี้' },
            { id: '7days', label: '7 วัน' },
            { id: 'month', label: 'เดือนนี้' },
            { id: 'custom', label: 'เลือกวัน' },
            { id: 'all', label: 'ทั้งหมด' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setPreset(btn.id as DatePreset)}
              className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
                preset === btn.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              aria-label="เลือกวันที่ต้องการดูรายงาน"
              className="min-h-[42px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-white"
            />
          </div>
        )}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="col-span-2 lg:col-span-1 rounded-2xl bg-emerald-600 p-4 text-white">
          <div className="text-xs font-medium text-emerald-100">ยอดรับเงินรวม ({periodLabel})</div>
          <div className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums">
            ฿{formatTHB(metrics.totalRevenue)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">จำนวนครั้ง / เฉลี่ยต่อบิล</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {metrics.count} <span className="text-xs font-semibold text-slate-500">ครั้ง</span>
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
              เฉลี่ย ฿{formatTHB(metrics.averagePerBill)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดรับเงินสด</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            ฿{formatTHB(metrics.cashTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดรับผ่าน QR</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            ฿{formatTHB(metrics.qrTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ชำระแบบผสม</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            ฿{formatTHB(metrics.mixedTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดก่อนส่วนลด</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            ฿{formatTHB(metrics.subtotalBeforeDiscountTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดส่วนลดรวม</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            ฿{formatTHB(metrics.discountTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอด VAT 7% รวม</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            ฿{formatTHB(metrics.vatTotal)}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Daily Revenue Bar Chart */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">กราฟรายรับรายวัน</h2>
            </div>
            {hoveredDay && (
              <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">
                {hoveredDay}
              </span>
            )}
          </div>

          {dailySeries.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              ยังไม่มีข้อมูลรายรับในช่วงวันที่นี้
            </div>
          ) : (
            <div className="flex items-end gap-2 h-48 pt-6">
              {dailySeries.map((day) => {
                const heightPct = Math.max(8, Math.round((day.total / maxDaily) * 100));
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => setHoveredDay(`${day.label}: ฿${formatTHB(day.total)} (${day.count} ครั้ง)`)}
                    onMouseEnter={() =>
                      setHoveredDay(`${day.label}: ฿${formatTHB(day.total)} (${day.count} ครั้ง)`)
                    }
                    className="group flex-1 flex flex-col items-center justify-end h-full min-w-0 focus:outline-none"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1 truncate w-full text-center">
                      {day.total >= 1000 ? `${(day.total / 1000).toFixed(1)}k` : Math.round(day.total)}
                    </span>
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full max-w-[36px] rounded-t-lg bg-emerald-500 group-hover:bg-emerald-400 transition-colors"
                    />
                    <span className="mt-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate w-full text-center">
                      {day.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Payment Channel Donut Chart */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            สัดส่วนช่องทางการชำระเงิน
          </h2>

          {donutSegments.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              ยังไม่มีข้อมูลสัดส่วนการชำระเงิน
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-5">
              <div className="relative h-36 w-36 shrink-0">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800"
                    strokeWidth="12"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.key}
                      cx="50"
                      cy="50"
                      r="42"
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="12"
                      strokeDasharray={seg.dasharray}
                      strokeDashoffset={seg.dashoffset}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">รวม</span>
                  <span className="text-xs font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                    ฿{formatTHB(metrics.totalRevenue, false)}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2.5 text-xs">
                {donutSegments.map((seg) => (
                  <div key={seg.key} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-sm shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {seg.label}
                      </span>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-white">
                        ฿{formatTHB(seg.value, false)}
                      </span>
                      <span className="ml-1.5 text-slate-500">({seg.pct}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Reference Metadata & Daily Breakdown Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">ข้อมูลอ้างอิงรายงาน</h2>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-500 dark:text-slate-400">เลขที่อ้างอิง</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">{referenceCode}</span>
            </div>
            <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-500 dark:text-slate-400">ชื่อร้านค้า</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {settings.shopName || 'ร้านค้าของฉัน'}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-500 dark:text-slate-400">พร้อมเพย์อ้างอิง</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {settings.promptPayNumber ? formatPromptPayDisplay(settings.promptPayNumber) : 'ไม่ได้ระบุ'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">ช่วงข้อมูล</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">{periodLabel}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
            ตารางสรุปรายวันแยกตามช่องทางชำระเงิน
          </h2>
          {dailyRowsAll.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              ยังไม่มีรายการคิดเงินในช่วงวันที่ที่เลือก
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">วันที่</th>
                    <th className="py-2 px-2 text-right font-semibold">บิล</th>
                    <th className="py-2 px-2 text-right font-semibold">เงินสด</th>
                    <th className="py-2 px-2 text-right font-semibold">QR</th>
                    <th className="py-2 px-2 text-right font-semibold">ผสม</th>
                    <th className="py-2 pl-3 text-right font-semibold">ยอดสุทธิ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {[...dailyRowsAll].reverse().map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        {row.count}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        ฿{formatTHB(row.cashTotal, false)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        ฿{formatTHB(row.qrTotal, false)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        ฿{formatTHB(row.mixedTotal, false)}
                      </td>
                      <td className="py-2 pl-3 text-right font-bold text-emerald-600 dark:text-emerald-400 font-mono whitespace-nowrap">
                        ฿{formatTHB(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Reference Transactions Preview Table */}
      {filteredTransactions.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              รายการใบเสร็จอ้างอิงในรายงาน
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              แสดง {Math.min(10, filteredTransactions.length)} จาก {filteredTransactions.length} รายการ
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-semibold">เลขที่ใบเสร็จ</th>
                  <th className="py-2 px-2 font-semibold">วันที่ - เวลา</th>
                  <th className="py-2 px-2 font-semibold">ช่องทาง</th>
                  <th className="py-2 pl-3 text-right font-semibold">ยอดสุทธิ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredTransactions.slice(0, 10).map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2 pr-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      #{tx.receiptNo}
                    </td>
                    <td className="py-2 px-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatThaiDateTime(tx.createdAt)}
                    </td>
                    <td className="py-2 px-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatPaymentMethodThai(tx.paymentMethod)}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      ฿{formatTHB(tx.netTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
