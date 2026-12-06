import React, { useState } from 'react';
import { CheckCircle2, Download, FileText, Share2, X } from 'lucide-react';
import { TransactionRecord } from '../types/cashier';
import { formatTHB } from '../utils/calculatorEngine';
import {
  downloadCanvasAsPNG,
  downloadReceiptPDF,
  formatPaymentMethodThai,
  formatThaiDateTime,
  renderReceiptCanvas,
  shareOrDownloadCanvasPNG,
} from '../utils/exportUtils';

interface ReceiptModalProps {
  transaction: TransactionRecord | null;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ transaction, onClose }) => {
  const [feedback, setFeedback] = useState<string>('');

  if (!transaction) return null;

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 3000);
  };

  const handleDownloadPNG = async () => {
    try {
      const canvas = renderReceiptCanvas(transaction);
      await downloadCanvasAsPNG(canvas, `receipt-${transaction.receiptNo}.png`);
      notify('บันทึกรูปภาพใบเสร็จแล้ว');
    } catch {
      notify('ไม่สามารถบันทึกรูปภาพได้');
    }
  };

  const handleDownloadPDF = () => {
    try {
      downloadReceiptPDF(transaction);
      notify('บันทึกไฟล์ PDF ใบเสร็จแล้ว');
    } catch {
      notify('ไม่สามารถสร้างไฟล์ PDF ได้');
    }
  };

  const handleShare = async () => {
    try {
      const canvas = renderReceiptCanvas(transaction);
      const outcome = await shareOrDownloadCanvasPNG(
        canvas,
        `receipt-${transaction.receiptNo}.png`,
        `ใบเสร็จ ${transaction.receiptNo}`
      );
      notify(outcome === 'shared' ? 'เปิดหน้าต่างแชร์เรียบร้อย' : 'บันทึกรูปภาพใบเสร็จแล้ว');
    } catch {
      notify('ไม่สามารถแชร์ใบเสร็จได้');
    }
  };

  const displayItems =
    transaction.items.length > 0
      ? transaction.items
      : [{ id: '1', label: 'รายการคิดเงิน', amount: transaction.subtotalBeforeDiscount }];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ใบเสร็จรับเงิน"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto custom-scrollbar rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">ใบเสร็จรับเงิน</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดใบเสร็จ"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Receipt Paper Card */}
        <div className="p-5">
          <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4 text-sm">
            <div className="text-center pb-3 border-b border-dashed border-slate-300 dark:border-slate-700">
              <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                {transaction.shopName}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ใบเสร็จรับเงินอย่างย่อ
              </div>
              <div className="mt-1.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                #{transaction.receiptNo} · {formatThaiDateTime(transaction.createdAt)}
              </div>
            </div>

            {/* Items */}
            <div className="py-3 space-y-2 border-b border-dashed border-slate-300 dark:border-slate-700">
              {displayItems.map((item) => (
                <div key={item.id} className="flex justify-between gap-2 text-slate-700 dark:text-slate-200">
                  <span className="truncate">
                    {item.label}
                    {item.expression && (
                      <span className="ml-1 font-mono text-xs text-slate-400">({item.expression})</span>
                    )}
                  </span>
                  <span className="font-mono font-semibold tabular-nums shrink-0">
                    ฿{formatTHB(item.amount)}
                  </span>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="py-3 space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 tabular-nums">
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>ยอดรวมก่อนส่วนลด</span>
                <span>฿{formatTHB(transaction.subtotalBeforeDiscount)}</span>
              </div>
              {transaction.discountAmount > 0 && (
                <div className="flex justify-between text-xs text-amber-600 dark:text-amber-400">
                  <span>
                    ส่วนลด{' '}
                    {transaction.discountType === 'percent' ? `(${transaction.discountValue}%)` : ''}
                  </span>
                  <span>-฿{formatTHB(transaction.discountAmount)}</span>
                </div>
              )}
              {transaction.vatEnabled && (
                <div className="flex justify-between text-xs text-blue-600 dark:text-blue-400">
                  <span>ภาษีมูลค่าเพิ่ม (VAT 7%)</span>
                  <span>฿{formatTHB(transaction.vatAmount)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1.5 text-base font-extrabold text-slate-900 dark:text-white">
                <span>ยอดสุทธิ</span>
                <span className="text-xl text-emerald-600 dark:text-emerald-400 font-mono">
                  ฿{formatTHB(transaction.netTotal)}
                </span>
              </div>
            </div>

            {/* Payment & Change */}
            <div className="pt-3 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between font-semibold text-slate-800 dark:text-slate-200">
                <span>ช่องทางการชำระเงิน</span>
                <span>{formatPaymentMethodThai(transaction.paymentMethod)}</span>
              </div>
              {transaction.cashReceived > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>รับเงินสด</span>
                  <span>฿{formatTHB(transaction.cashReceived)}</span>
                </div>
              )}
              {transaction.qrAmount > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>รับผ่าน QR PromptPay</span>
                  <span>฿{formatTHB(transaction.qrAmount)}</span>
                </div>
              )}
              {transaction.changeAmount > 0 && (
                <div className="flex justify-between font-bold text-blue-600 dark:text-blue-400">
                  <span>เงินทอน</span>
                  <span>฿{formatTHB(transaction.changeAmount)}</span>
                </div>
              )}
              {transaction.changeBreakdown && transaction.changeBreakdown.length > 0 && (
                <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  ทอน: {transaction.changeBreakdown.map((c) => `${c.label} × ${c.count}`).join(', ')}
                </div>
              )}
            </div>
          </div>

          {feedback && (
            <p className="mt-3 text-center text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {feedback}
            </p>
          )}

          {/* Export / Share Buttons */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadPNG()}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
              <span>รูป PNG</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <FileText className="h-4 w-4" />
              <span>ไฟล์ PDF</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-blue-600 p-2 text-xs font-bold text-white hover:bg-blue-500"
            >
              <Share2 className="h-4 w-4" />
              <span>แชร์</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mt-3 min-h-[48px] w-full rounded-2xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500"
          >
            เสร็จสิ้น / คิดเงินรายการถัดไป
          </button>
        </div>
      </div>
    </div>
  );
};
