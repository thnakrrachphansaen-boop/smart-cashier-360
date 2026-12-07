import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { AppSettings, BackupPayload, PaymentMethod, TransactionRecord } from '../types/cashier';
import { formatTHB } from './calculatorEngine';
import { formatPromptPayDisplay } from './promptPay';

export function formatThaiDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('th-TH', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatScanDateTime(date: Date): {
  dateText: string;
  timeText: string;
  fullText: string;
} {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyyTH = String(date.getFullYear() + 543);
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const dateText = `${dd}/${mm}/${yyyyTH}`;
  const timeText = `${hh}:${min}:${ss} น.`;
  return { dateText, timeText, fullText: `${dateText} เวลา ${timeText}` };
}

/**
 * Generate a unique transaction reference number anchored to ว/ด/ปี (DDMMYYYY Buddhist Era).
 * Example: SC-04122569-0001
 */
export function generateTransactionRefNo(
  date: Date,
  existingTransactions: TransactionRecord[]
): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyyTH = String(date.getFullYear() + 543);
  const prefix = `SC-${dd}${mm}${yyyyTH}-`;

  let maxSeq = 0;
  for (const tx of existingTransactions) {
    if (tx.receiptNo.startsWith(prefix)) {
      const suffix = tx.receiptNo.slice(prefix.length);
      const num = parseInt(suffix, 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}${nextSeq}`;
}

export function formatPaymentMethodThai(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'เงินสด';
    case 'qr':
      return 'QR PromptPay';
    case 'mixed':
      return 'เงินสด + QR PromptPay';
  }
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Export transactions history as UTF-8 BOM CSV for seamless Thai Excel/Sheets opening.
 */
export function exportTransactionsToCSV(transactions: TransactionRecord[]): void {
  const headers = [
    'เลขที่ใบเสร็จ',
    'วันที่-เวลา',
    'รายการคำนวณ',
    'ยอดก่อนส่วนลด (บาท)',
    'ส่วนลด (บาท)',
    'VAT 7% (บาท)',
    'ยอดสุทธิ (บาท)',
    'ช่องทางชำระเงิน',
    'รับเงินสด (บาท)',
    'รับผ่าน QR (บาท)',
    'รวมรับเงิน (บาท)',
    'เงินทอน (บาท)',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = transactions.map((tx) => {
    const itemSummary =
      tx.items.length > 0
        ? tx.items.map((it) => `${it.label}: ${it.amount.toFixed(2)}`).join(' | ')
        : `ยอดคำนวณ: ${tx.subtotalBeforeDiscount.toFixed(2)}`;
    return [
      tx.receiptNo,
      formatThaiDateTime(tx.createdAt),
      itemSummary,
      tx.subtotalBeforeDiscount.toFixed(2),
      tx.discountAmount.toFixed(2),
      tx.vatAmount.toFixed(2),
      tx.netTotal.toFixed(2),
      formatPaymentMethodThai(tx.paymentMethod),
      tx.cashReceived.toFixed(2),
      tx.qrAmount.toFixed(2),
      tx.totalReceived.toFixed(2),
      tx.changeAmount.toFixed(2),
    ]
      .map(escapeCsv)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerFileDownload(blob, `smart-cashier-360-history-${dateStamp}.csv`);
}

/**
 * Export full JSON backup.
 */
export function exportBackupJSON(settings: AppSettings, transactions: TransactionRecord[]): void {
  const payload: BackupPayload = {
    app: 'SMART_CASHIER_360',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    transactions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerFileDownload(blob, `smart-cashier-360-backup-${dateStamp}.json`);
}

/**
 * Render PromptPay QR Card onto a crisp high-res PNG canvas for download/share.
 */
export async function renderPromptPayCardCanvas(options: {
  payload: string;
  amount: number;
  promptPayNumber: string;
  promptPayName?: string;
  shopName: string;
  transactionRefNo?: string;
  timestampText?: string;
}): Promise<HTMLCanvasElement> {
  const width = 720;
  const hasMeta = Boolean(options.transactionRefNo || options.timestampText);
  const height = hasMeta ? 1020 : 940;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas ได้');

  // White card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Top PromptPay Navy Header
  ctx.fillStyle = '#113F67';
  ctx.fillRect(0, 0, width, 130);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Thai QR Payment · พร้อมเพย์', width / 2, 68);

  ctx.fillStyle = '#BAE6FD';
  ctx.font = '500 22px "Noto Sans Thai", sans-serif';
  ctx.fillText(options.shopName || 'SMART CASHIER 360', width / 2, 106);

  if (options.promptPayName) {
    ctx.fillStyle = '#334155';
    ctx.font = '500 18px "Noto Sans Thai", sans-serif';
    ctx.fillText(`ชื่อบัญชี: ${options.promptPayName}`, width / 2, 151);
  }

  // Generate QR code canvas
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, options.payload, {
    width: 480,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });

  // Subtle frame around QR
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 3;
  ctx.strokeRect(110, 170, 500, 500);
  ctx.drawImage(qrCanvas, 120, 180, 480, 480);

  // Amount text
  ctx.fillStyle = '#475569';
  ctx.font = '600 24px "Noto Sans Thai", sans-serif';
  ctx.fillText('ยอดที่ต้องชำระ', width / 2, 710);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 58px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
  ctx.fillText(`฿ ${formatTHB(options.amount)}`, width / 2, 780);

  ctx.fillStyle = '#334155';
  ctx.font = '500 23px "Noto Sans Thai", sans-serif';
  ctx.fillText(`พร้อมเพย์: ${formatPromptPayDisplay(options.promptPayNumber)}`, width / 2, 835);

  if (hasMeta) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(64, 862, width - 128, 86);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.strokeRect(64, 862, width - 128, 86);

    if (options.transactionRefNo) {
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 20px "JetBrains Mono", "Noto Sans Thai", sans-serif';
      ctx.fillText(`หมายเลขทำรายการ: ${options.transactionRefNo}`, width / 2, 896);
    }
    if (options.timestampText) {
      ctx.fillStyle = '#475569';
      ctx.font = '500 18px "Noto Sans Thai", sans-serif';
      ctx.fillText(`วัน/เวลา: ${options.timestampText}`, width / 2, 930);
    }
  }

  ctx.fillStyle = '#1E40AF';
  ctx.font = '600 18px "Noto Sans Thai", sans-serif';
  ctx.fillText(
    'ตรวจสอบรายการ: กรุณาตรวจสอบยอดเงินและหมายเลขทำรายการก่อนชำระเงิน',
    width / 2,
    hasMeta ? 988 : 902
  );

  return canvas;
}

/**
 * Render Receipt onto a sharp 2x thermal-style Canvas (supports Thai glyphs cleanly).
 */
export function renderReceiptCanvas(tx: TransactionRecord): HTMLCanvasElement {
  const width = 680;
  const lineHeight = 36;
  const itemsCount = Math.max(1, tx.items.length);
  const hasChangeBreakdown = tx.changeBreakdown && tx.changeBreakdown.length > 0;
  const estimatedHeight =
    430 +
    itemsCount * 40 +
    (tx.discountAmount > 0 ? 38 : 0) +
    (tx.vatEnabled ? 38 : 0) +
    (hasChangeBreakdown ? 48 + tx.changeBreakdown.length * 32 : 0) +
    110;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = estimatedHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas ใบเสร็จได้');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, estimatedHeight);

  const padX = 48;
  let y = 64;

  // Shop header
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px "Noto Sans Thai", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(tx.shopName || 'ร้านค้าของฉัน', width / 2, y);
  y += 38;

  ctx.fillStyle = '#475569';
  ctx.font = '500 21px "Noto Sans Thai", sans-serif';
  ctx.fillText('ใบเสร็จรับเงินอย่างย่อ · SMART CASHIER 360', width / 2, y);
  y += 34;

  ctx.fillStyle = '#64748B';
  ctx.font = '400 19px "JetBrains Mono", "Noto Sans Thai", sans-serif';
  ctx.fillText(`เลขที่ ${tx.receiptNo}  |  ${formatThaiDateTime(tx.createdAt)}`, width / 2, y);
  y += 28;

  const drawDashedLine = (posY: number) => {
    ctx.save();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(padX, posY);
    ctx.lineTo(width - padX, posY);
    ctx.stroke();
    ctx.restore();
  };

  drawDashedLine(y);
  y += 36;

  const drawRow = (left: string, right: string, bold = false, color = '#0F172A', size = 22) => {
    ctx.fillStyle = color;
    ctx.font = `${bold ? 'bold' : '500'} ${size}px "Noto Sans Thai", "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(left, padX, y);
    ctx.textAlign = 'right';
    ctx.fillText(right, width - padX, y);
    y += lineHeight;
  };

  // Items
  const displayItems =
    tx.items.length > 0
      ? tx.items
      : [{ id: '1', label: 'รายการคิดเงิน', amount: tx.subtotalBeforeDiscount }];

  for (let i = 0; i < displayItems.length; i++) {
    const it = displayItems[i];
    const title = it.expression ? `${it.label} (${it.expression})` : it.label;
    drawRow(title.slice(0, 34), `฿${formatTHB(it.amount)}`, false, '#1E293B', 22);
  }

  y += 8;
  drawDashedLine(y);
  y += 36;

  drawRow('ยอดรวมก่อนส่วนลด', `฿${formatTHB(tx.subtotalBeforeDiscount)}`, false, '#334155', 22);
  if (tx.discountAmount > 0) {
    const discLabel =
      tx.discountType === 'percent' ? `ส่วนลด (${tx.discountValue}%)` : 'ส่วนลด';
    drawRow(discLabel, `-฿${formatTHB(tx.discountAmount)}`, false, '#D97706', 22);
  }
  if (tx.vatEnabled) {
    drawRow('ภาษีมูลค่าเพิ่ม (VAT 7%)', `฿${formatTHB(tx.vatAmount)}`, false, '#334155', 22);
  }

  y += 4;
  drawRow('ยอดสุทธิ', `฿${formatTHB(tx.netTotal)}`, true, '#059669', 30);

  y += 6;
  drawDashedLine(y);
  y += 36;

  drawRow('ชำระโดย', formatPaymentMethodThai(tx.paymentMethod), true, '#0F172A', 22);
  if (tx.paymentMethod === 'cash') {
    drawRow('รับเงินสด', `฿${formatTHB(tx.cashReceived)}`, false, '#334155', 22);
    drawRow('เงินทอน', `฿${formatTHB(tx.changeAmount)}`, true, '#2563EB', 24);
  } else if (tx.paymentMethod === 'qr') {
    drawRow('รับผ่าน QR PromptPay', `฿${formatTHB(tx.qrAmount)}`, false, '#334155', 22);
  } else {
    drawRow('รับเงินสด', `฿${formatTHB(tx.cashReceived)}`, false, '#334155', 22);
    drawRow('รับผ่าน QR PromptPay', `฿${formatTHB(tx.qrAmount)}`, false, '#334155', 22);
    if (tx.changeAmount > 0) {
      drawRow('เงินทอน', `฿${formatTHB(tx.changeAmount)}`, true, '#2563EB', 24);
    }
  }

  if (hasChangeBreakdown) {
    y += 8;
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'left';
    ctx.font = '600 19px "Noto Sans Thai", sans-serif';
    ctx.fillText('รายละเอียดเงินทอน:', padX, y);
    y += 30;
    for (const part of tx.changeBreakdown) {
      ctx.fillStyle = '#475569';
      ctx.font = '400 18px "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`• ${part.label}`, padX + 12, y);
      ctx.textAlign = 'right';
      ctx.fillText(`${part.count} ${part.unit}`, width - padX, y);
      y += 28;
    }
  }

  y += 24;
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'center';
  ctx.font = '500 20px "Noto Sans Thai", sans-serif';
  ctx.fillText('ขอบคุณที่ใช้บริการ', width / 2, y);

  return canvas;
}

export async function downloadCanvasAsPNG(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ PNG ได้');
  triggerFileDownload(blob, filename);
}

export async function shareOrDownloadCanvasPNG(
  canvas: HTMLCanvasElement,
  filename: string,
  title: string
): Promise<'shared' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('ไม่สามารถสร้างรูปภาพได้');

  const file = new File([blob], filename, { type: 'image/png' });
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title,
        files: [file],
      });
      return 'shared';
    } catch {
      // User cancelled share or browser blocked; fallback to download
    }
  }

  triggerFileDownload(blob, filename);
  return 'downloaded';
}

export function downloadReceiptPDF(tx: TransactionRecord): void {
  const canvas = renderReceiptCanvas(tx);
  const imgData = canvas.toDataURL('image/png');
  const pxToMm = 0.264583;
  const pdfWidth = 80; // 80mm receipt width
  const ratio = canvas.height / canvas.width;
  const pdfHeight = Math.max(100, pdfWidth * ratio);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pdfWidth, pdfHeight],
  });
  doc.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfWidth * ratio, undefined, 'FAST');
  doc.save(`receipt-${tx.receiptNo}.pdf`);
  void pxToMm;
}

export interface ReportDailyRow {
  dateLabel: string;
  count: number;
  cashTotal: number;
  qrTotal: number;
  mixedTotal: number;
  total: number;
}

export interface ReportSummaryExport {
  referenceCode: string;
  generatedAt: string;
  periodLabel: string;
  shopName: string;
  promptPayNumber?: string;
  subtotalBeforeDiscountTotal: number;
  totalRevenue: number;
  count: number;
  averagePerBill: number;
  cashTotal: number;
  qrTotal: number;
  mixedTotal: number;
  discountTotal: number;
  vatTotal: number;
  dailyRows: ReportDailyRow[];
  transactions: TransactionRecord[];
}

function buildReportCanvas(
  report: ReportSummaryExport,
  includeTransactions = true
): HTMLCanvasElement {
  const width = 1240;
  const dailyRows = report.dailyRows.slice(0, 15);
  const txRows = includeTransactions ? report.transactions.slice(0, 18) : [];

  const dailySectionH = 115 + Math.max(1, dailyRows.length) * 46;
  const txSectionH =
    txRows.length > 0 ? 120 + txRows.length * 46 + (report.transactions.length > 18 ? 36 : 0) : 0;
  const height = 650 + dailySectionH + txSectionH + 80;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas รายงานสรุปยอดได้');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Header strip
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, width, 168);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.font = 'bold 40px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
  ctx.fillText('SMART CASHIER 360 — รายงานสรุปยอด', 56, 62);

  ctx.fillStyle = '#BAE6FD';
  ctx.font = '600 21px "Noto Sans Thai", sans-serif';
  ctx.fillText(`ร้านค้า: ${report.shopName || 'ร้านค้าของฉัน'}   |   ช่วงข้อมูล: ${report.periodLabel}`, 56, 102);

  const ppDisplay = report.promptPayNumber ? formatPromptPayDisplay(report.promptPayNumber) : 'ไม่ได้ระบุ';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px "JetBrains Mono", "Noto Sans Thai", sans-serif';
  ctx.fillText(
    `อ้างอิง: ${report.referenceCode}   |   พร้อมเพย์: ${ppDisplay}   |   ออกรายงาน: ${formatThaiDateTime(
      report.generatedAt
    )}`,
    56,
    138
  );

  // KPI Cards (3x3 structured grid)
  const safeTotal = Math.max(1, report.totalRevenue);
  const pct = (val: number) =>
    report.totalRevenue > 0 ? `${Math.round((val / safeTotal) * 100)}%` : '0%';

  const cards = [
    { title: 'ยอดรับสุทธิรวม', val: `฿${formatTHB(report.totalRevenue)}`, accent: '#059669' },
    { title: 'จำนวนรายการที่คิดเงิน', val: `${report.count} ครั้ง`, accent: '#2563EB' },
    { title: 'ยอดเฉลี่ยต่อบิล', val: `฿${formatTHB(report.averagePerBill)}`, accent: '#0F172A' },
    { title: 'ยอดรวมก่อนส่วนลด', val: `฿${formatTHB(report.subtotalBeforeDiscountTotal)}`, accent: '#334155' },
    { title: 'ส่วนลดรวม', val: `-฿${formatTHB(report.discountTotal)}`, accent: '#D97706' },
    { title: 'VAT 7% รวม', val: `฿${formatTHB(report.vatTotal)}`, accent: '#0284C7' },
    { title: `เงินสด (${pct(report.cashTotal)})`, val: `฿${formatTHB(report.cashTotal)}`, accent: '#059669' },
    { title: `QR PromptPay (${pct(report.qrTotal)})`, val: `฿${formatTHB(report.qrTotal)}`, accent: '#2563EB' },
    { title: `เงินสด + QR (${pct(report.mixedTotal)})`, val: `฿${formatTHB(report.mixedTotal)}`, accent: '#D97706' },
  ];

  const cardW = 360;
  const cardH = 118;
  const gap = 24;
  cards.forEach((c, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = 56 + col * (cardW + gap);
    const y = 198 + row * (cardH + 18);

    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(x, y, cardW, cardH);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, cardW, cardH);

    ctx.fillStyle = '#64748B';
    ctx.font = '600 19px "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(c.title, x + 22, y + 40);

    ctx.fillStyle = c.accent;
    ctx.font = 'bold 31px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.fillText(c.val, x + 22, y + 90);
  });

  // Daily Summary Table
  let y = 626;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 26px "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('สรุปยอดรายวันแยกตามช่องทางชำระเงิน', 56, y);
  y += 22;

  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(56, y, width - 112, 50);
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 19px "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('วันที่', 76, y + 32);
  ctx.textAlign = 'right';
  ctx.fillText('รายการ', 410, y + 32);
  ctx.fillText('เงินสด', 600, y + 32);
  ctx.fillText('QR PromptPay', 800, y + 32);
  ctx.fillText('ผสม', 980, y + 32);
  ctx.fillText('ยอดสุทธิ (บาท)', width - 76, y + 32);
  y += 50;

  if (dailyRows.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'center';
    ctx.font = '500 20px "Noto Sans Thai", sans-serif';
    ctx.fillText('ไม่มีรายการคิดเงินในช่วงวันที่ที่เลือก', width / 2, y + 32);
    y += 46;
  } else {
    dailyRows.forEach((r, idx) => {
      const rowY = y + idx * 46;
      if (idx % 2 === 1) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(56, rowY, width - 112, 46);
      }
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(56, rowY + 46);
      ctx.lineTo(width - 56, rowY + 46);
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = '500 19px "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(r.dateLabel, 76, rowY + 30);

      ctx.textAlign = 'right';
      ctx.fillText(`${r.count} ครั้ง`, 410, rowY + 30);
      ctx.fillStyle = '#334155';
      ctx.fillText(`฿${formatTHB(r.cashTotal, false)}`, 600, rowY + 30);
      ctx.fillText(`฿${formatTHB(r.qrTotal, false)}`, 800, rowY + 30);
      ctx.fillText(`฿${formatTHB(r.mixedTotal, false)}`, 980, rowY + 30);

      ctx.fillStyle = '#059669';
      ctx.font = 'bold 19px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
      ctx.fillText(`฿${formatTHB(r.total)}`, width - 76, rowY + 30);
    });
    y += dailyRows.length * 46;
  }

  // Reference transactions table
  if (txRows.length > 0) {
    y += 46;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 26px "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('รายการอ้างอิงในรายงาน (เลขที่ใบเสร็จ)', 56, y);
    y += 22;

    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(56, y, width - 112, 48);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 18px "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('เลขที่ใบเสร็จ', 76, y + 31);
    ctx.fillText('วันที่ - เวลา', 250, y + 31);
    ctx.fillText('ช่องทางชำระ', 495, y + 31);
    ctx.textAlign = 'right';
    ctx.fillText('ส่วนลด / VAT', 845, y + 31);
    ctx.fillText('ยอดสุทธิ', width - 76, y + 31);
    y += 48;

    txRows.forEach((tx, idx) => {
      const ry = y + idx * 46;
      if (idx % 2 === 1) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(56, ry, width - 112, 46);
      }
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(56, ry + 46);
      ctx.lineTo(width - 56, ry + 46);
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 17px "JetBrains Mono", "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`#${tx.receiptNo}`, 76, ry + 30);

      ctx.fillStyle = '#334155';
      ctx.font = '400 17px "Noto Sans Thai", sans-serif';
      ctx.fillText(formatThaiDateTime(tx.createdAt), 250, ry + 30);
      ctx.fillText(formatPaymentMethodThai(tx.paymentMethod), 495, ry + 30);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748B';
      const discVat = `${tx.discountAmount > 0 ? `-฿${formatTHB(tx.discountAmount, false)}` : '-'} / ${
        tx.vatEnabled ? `฿${formatTHB(tx.vatAmount, false)}` : '-'
      }`;
      ctx.fillText(discVat, 845, ry + 30);

      ctx.fillStyle = '#059669';
      ctx.font = 'bold 18px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
      ctx.fillText(`฿${formatTHB(tx.netTotal)}`, width - 76, ry + 30);
    });
    y += txRows.length * 46;

    if (report.transactions.length > 18) {
      y += 28;
      ctx.fillStyle = '#64748B';
      ctx.font = '500 17px "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(
        `แสดงรายการอ้างอิงล่าสุด 18 รายการ จากทั้งหมด ${report.transactions.length} รายการ (ส่งออก CSV เพื่อดูครบทุกรายการ)`,
        56,
        y
      );
    }
  }

  // Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 16px "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `SMART CASHIER 360 · เอกสารรายงานสรุปยอด · เลขที่อ้างอิง ${report.referenceCode}`,
    width / 2,
    height - 28
  );

  return canvas;
}

/**
 * Export Thai Summary Report as crisp PDF via high-DPI Canvas -> jsPDF.
 */
export function downloadReportPDF(report: ReportSummaryExport): void {
  const singlePageFit = report.dailyRows.length <= 8 && report.transactions.length <= 6;
  const firstCanvas = buildReportCanvas(report, singlePageFit);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const addCanvasToPage = (canvas: HTMLCanvasElement) => {
    const imgData = canvas.toDataURL('image/png');
    const ratio = canvas.height / canvas.width;
    let renderW = pageWidth;
    let renderH = pageWidth * ratio;
    if (renderH > pageHeight) {
      renderH = pageHeight;
      renderW = pageHeight / ratio;
    }
    doc.addImage(imgData, 'PNG', (pageWidth - renderW) / 2, 0, renderW, renderH, undefined, 'FAST');
  };

  addCanvasToPage(firstCanvas);

  if (!singlePageFit && report.transactions.length > 0) {
    const rowsPerPage = 22;
    const chunks: TransactionRecord[][] = [];
    for (let i = 0; i < report.transactions.length; i += rowsPerPage) {
      chunks.push(report.transactions.slice(i, i + rowsPerPage));
    }
    chunks.forEach((chunk, idx) => {
      doc.addPage();
      const txCanvas = renderHistoryPageCanvas({
        transactions: chunk,
        allTransactions: report.transactions,
        pageIndex: idx,
        totalPages: chunks.length,
        filterLabel: `${report.periodLabel} · อ้างอิง ${report.referenceCode}`,
      });
      addCanvasToPage(txCanvas);
    });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`smart-cashier-360-report-${dateStamp}.pdf`);
}

export async function downloadReportPNG(report: ReportSummaryExport): Promise<void> {
  const canvas = buildReportCanvas(report);
  const dateStamp = new Date().toISOString().slice(0, 10);
  await downloadCanvasAsPNG(canvas, `smart-cashier-360-report-${dateStamp}.png`);
}

export async function downloadReportJPG(report: ReportSummaryExport): Promise<void> {
  const canvas = buildReportCanvas(report);
  const dateStamp = new Date().toISOString().slice(0, 10);
  await downloadCanvasAsJPG(canvas, `smart-cashier-360-report-${dateStamp}.jpg`);
}

export function exportReportSummaryToCSV(report: ReportSummaryExport): void {
  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines: string[] = [];
  const pushRow = (cols: Array<string | number>) => {
    lines.push(cols.map(escapeCsv).join(','));
  };

  pushRow(['รายงานสรุปยอด SMART CASHIER 360']);
  pushRow(['เลขที่อ้างอิง', report.referenceCode]);
  pushRow(['ชื่อร้าน', report.shopName || 'ร้านค้าของฉัน']);
  pushRow(['พร้อมเพย์อ้างอิง', report.promptPayNumber ? formatPromptPayDisplay(report.promptPayNumber) : '-']);
  pushRow(['ช่วงข้อมูล', report.periodLabel]);
  pushRow(['วันที่ออกรายงาน', formatThaiDateTime(report.generatedAt)]);
  lines.push('');

  pushRow(['ภาพรวมยอดรับเงิน', 'จำนวน']);
  pushRow(['ยอดรวมก่อนส่วนลด (บาท)', report.subtotalBeforeDiscountTotal.toFixed(2)]);
  pushRow(['ส่วนลดรวม (บาท)', report.discountTotal.toFixed(2)]);
  pushRow(['VAT 7% รวม (บาท)', report.vatTotal.toFixed(2)]);
  pushRow(['ยอดรับสุทธิรวม (บาท)', report.totalRevenue.toFixed(2)]);
  pushRow(['จำนวนรายการ (ครั้ง)', report.count]);
  pushRow(['ยอดเฉลี่ยต่อบิล (บาท)', report.averagePerBill.toFixed(2)]);
  pushRow(['ยอดรับเงินสด (บาท)', report.cashTotal.toFixed(2)]);
  pushRow(['ยอดรับผ่าน QR PromptPay (บาท)', report.qrTotal.toFixed(2)]);
  pushRow(['ยอดรับแบบผสม (บาท)', report.mixedTotal.toFixed(2)]);
  lines.push('');

  pushRow(['สรุปยอดรายวัน']);
  pushRow(['วันที่', 'จำนวนรายการ', 'เงินสด (บาท)', 'QR PromptPay (บาท)', 'เงินสด+QR (บาท)', 'ยอดสุทธิ (บาท)']);
  report.dailyRows.forEach((d) => {
    pushRow([
      d.dateLabel,
      d.count,
      d.cashTotal.toFixed(2),
      d.qrTotal.toFixed(2),
      d.mixedTotal.toFixed(2),
      d.total.toFixed(2),
    ]);
  });
  lines.push('');

  pushRow(['รายการอ้างอิงใบเสร็จทั้งหมด']);
  pushRow([
    'เลขที่ใบเสร็จ',
    'วันที่-เวลา',
    'ช่องทางชำระเงิน',
    'ยอดก่อนส่วนลด (บาท)',
    'ส่วนลด (บาท)',
    'VAT 7% (บาท)',
    'ยอดสุทธิ (บาท)',
    'รับเงินรวม (บาท)',
    'เงินทอน (บาท)',
  ]);
  report.transactions.forEach((tx) => {
    pushRow([
      tx.receiptNo,
      formatThaiDateTime(tx.createdAt),
      formatPaymentMethodThai(tx.paymentMethod),
      tx.subtotalBeforeDiscount.toFixed(2),
      tx.discountAmount.toFixed(2),
      tx.vatAmount.toFixed(2),
      tx.netTotal.toFixed(2),
      tx.totalReceived.toFixed(2),
      tx.changeAmount.toFixed(2),
    ]);
  });

  const csvContent = '\uFEFF' + lines.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerFileDownload(blob, `smart-cashier-360-report-${dateStamp}.csv`);
}

export async function downloadCanvasAsJPG(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.95)
  );
  if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ JPG ได้');
  triggerFileDownload(blob, filename);
}

function renderHistoryPageCanvas(options: {
  transactions: TransactionRecord[];
  allTransactions: TransactionRecord[];
  pageIndex: number;
  totalPages: number;
  filterLabel: string;
}): HTMLCanvasElement {
  const { transactions, allTransactions, pageIndex, totalPages, filterLabel } = options;
  const width = 1240;
  const rowH = 56;
  const headerH = pageIndex === 0 ? 310 : 140;
  const tableHeaderH = 52;
  const footerH = 70;
  const height = Math.max(600, headerH + tableHeaderH + transactions.length * rowH + footerH);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas ประวัติการคิดเงินได้');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Top Header Strip
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, width, 120);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.font = 'bold 34px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
  ctx.fillText('SMART CASHIER 360 — ประวัติการคิดเงิน', 56, 56);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 20px "Noto Sans Thai", sans-serif';
  ctx.fillText(
    `${filterLabel}  |  พิมพ์เมื่อ ${formatThaiDateTime(new Date().toISOString())}  |  หน้า ${pageIndex + 1}/${totalPages}`,
    56,
    94
  );

  // Summary strip on first page
  if (pageIndex === 0) {
    const totalSum = allTransactions.reduce((acc, t) => acc + t.netTotal, 0);
    const cashSum = allTransactions
      .filter((t) => t.paymentMethod === 'cash')
      .reduce((acc, t) => acc + t.netTotal, 0);
    const qrSum = allTransactions
      .filter((t) => t.paymentMethod === 'qr')
      .reduce((acc, t) => acc + t.netTotal, 0);
    const mixedSum = allTransactions
      .filter((t) => t.paymentMethod === 'mixed')
      .reduce((acc, t) => acc + t.netTotal, 0);

    const summaryCards = [
      { label: 'จำนวนรายการ', val: `${allTransactions.length} รายการ`, color: '#0F172A' },
      { label: 'ยอดรวมสุทธิ', val: `฿${formatTHB(totalSum)}`, color: '#059669' },
      { label: 'เงินสด / ผสม', val: `฿${formatTHB(cashSum + mixedSum)}`, color: '#2563EB' },
      { label: 'QR PromptPay', val: `฿${formatTHB(qrSum)}`, color: '#0F172A' },
    ];

    const cw = 266;
    const gap = 20;
    summaryCards.forEach((c, i) => {
      const x = 56 + i * (cw + gap);
      const y = 148;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(x, y, cw, 118);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cw, 118);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 18px "Noto Sans Thai", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(c.label, x + 20, y + 40);

      ctx.fillStyle = c.color;
      ctx.font = 'bold 26px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
      ctx.fillText(c.val, x + 20, y + 88);
    });
  }

  // Table header
  let y = headerH;
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(56, y, width - 112, tableHeaderH);
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 19px "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('เลขที่ใบเสร็จ', 72, y + 33);
  ctx.fillText('วันที่ - เวลา', 232, y + 33);
  ctx.fillText('ช่องทางชำระ', 465, y + 33);
  ctx.textAlign = 'right';
  ctx.fillText('ส่วนลด / VAT', 815, y + 33);
  ctx.fillText('รับ / ทอน', 1010, y + 33);
  ctx.fillText('ยอดสุทธิ', width - 72, y + 33);

  y += tableHeaderH;

  transactions.forEach((tx, idx) => {
    const ry = y + idx * rowH;
    if (idx % 2 === 1) {
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(56, ry, width - 112, rowH);
    }
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(56, ry + rowH);
    ctx.lineTo(width - 56, ry + rowH);
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 18px "JetBrains Mono", "Noto Sans Thai", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`#${tx.receiptNo}`, 72, ry + 35);

    ctx.fillStyle = '#334155';
    ctx.font = '400 18px "Noto Sans Thai", sans-serif';
    ctx.fillText(formatThaiDateTime(tx.createdAt), 232, ry + 35);
    ctx.fillText(formatPaymentMethodThai(tx.paymentMethod), 465, ry + 35);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = '400 17px "Noto Sans Thai", sans-serif';
    const discVat = `${tx.discountAmount > 0 ? `-฿${formatTHB(tx.discountAmount, false)}` : '-'} / ${
      tx.vatEnabled ? `฿${formatTHB(tx.vatAmount, false)}` : '-'
    }`;
    ctx.fillText(discVat, 815, ry + 35);

    ctx.fillText(
      `฿${formatTHB(tx.totalReceived, false)} / ฿${formatTHB(tx.changeAmount, false)}`,
      1010,
      ry + 35
    );

    ctx.fillStyle = '#059669';
    ctx.font = 'bold 19px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif';
    ctx.fillText(`฿${formatTHB(tx.netTotal)}`, width - 72, ry + 35);
  });

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 16px "Noto Sans Thai", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SMART CASHIER 360 · เอกสารประวัติการคิดเงิน', width / 2, height - 26);

  return canvas;
}

export function exportTransactionsToPDF(
  transactions: TransactionRecord[],
  filterLabel = 'รายการทั้งหมด'
): void {
  const rowsPerPage = 22;
  const chunks: TransactionRecord[][] = [];
  for (let i = 0; i < transactions.length; i += rowsPerPage) {
    chunks.push(transactions.slice(i, i + rowsPerPage));
  }
  if (chunks.length === 0) chunks.push([]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  chunks.forEach((chunk, idx) => {
    if (idx > 0) doc.addPage();
    const canvas = renderHistoryPageCanvas({
      transactions: chunk,
      allTransactions: transactions,
      pageIndex: idx,
      totalPages: chunks.length,
      filterLabel,
    });
    const imgData = canvas.toDataURL('image/png');
    const ratio = canvas.height / canvas.width;
    let renderW = pageWidth;
    let renderH = pageWidth * ratio;
    if (renderH > pageHeight) {
      renderH = pageHeight;
      renderW = pageHeight / ratio;
    }
    doc.addImage(imgData, 'PNG', (pageWidth - renderW) / 2, 0, renderW, renderH, undefined, 'FAST');
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`smart-cashier-360-history-${dateStamp}.pdf`);
}

export async function exportTransactionsToPNG(
  transactions: TransactionRecord[],
  filterLabel = 'รายการทั้งหมด'
): Promise<void> {
  const canvas = renderHistoryPageCanvas({
    transactions: transactions.slice(0, 100),
    allTransactions: transactions,
    pageIndex: 0,
    totalPages: 1,
    filterLabel,
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  await downloadCanvasAsPNG(canvas, `smart-cashier-360-history-${dateStamp}.png`);
}

export async function exportTransactionsToJPG(
  transactions: TransactionRecord[],
  filterLabel = 'รายการทั้งหมด'
): Promise<void> {
  const canvas = renderHistoryPageCanvas({
    transactions: transactions.slice(0, 100),
    allTransactions: transactions,
    pageIndex: 0,
    totalPages: 1,
    filterLabel,
  });
  const dateStamp = new Date().toISOString().slice(0, 10);
  await downloadCanvasAsJPG(canvas, `smart-cashier-360-history-${dateStamp}.jpg`);
}

