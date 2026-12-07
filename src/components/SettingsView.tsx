import React, { useRef, useState } from 'react';
import {
  Check, DatabaseBackup, Download, Moon, Store, Sun, Trash2, Upload, Vibrate, Volume2, VolumeX,
} from 'lucide-react';
import { AppSettings, TransactionRecord } from '../types/cashier';
import {
  downloadReportJPG, downloadReportPDF, downloadReportPNG, exportBackupJSON, exportReportSummaryToCSV,
  exportTransactionsToCSV, exportTransactionsToJPG, exportTransactionsToPDF, exportTransactionsToPNG,
  ReportSummaryExport,
} from '../utils/exportUtils';
import { triggerHaptic } from '../utils/haptics';
import { formatPromptPayDisplay, validatePromptPayTarget } from '../utils/promptPay';
import { validateBackupPayload } from '../utils/storage';

interface SettingsViewProps {
  settings: AppSettings;
  transactions: TransactionRecord[];
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRestoreBackup: (nextSettings: AppSettings, nextTxs: TransactionRecord[]) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  transactions,
  onSaveSettings,
  onRestoreBackup,
  onClearHistory,
}) => {
  const [shopName, setShopName] = useState<string>(settings.shopName);
  const [promptPayNumber, setPromptPayNumber] = useState<string>(settings.promptPayNumber);
  const [promptPayName, setPromptPayName] = useState<string>(settings.promptPayName);
  const [promptPayType, setPromptPayType] = useState<'mobile' | 'national_id'>(settings.promptPayType);
  const [defaultVat, setDefaultVat] = useState<boolean>(settings.defaultVatEnabled);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showMsg = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleSaveShopConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPhone = promptPayNumber.trim();
    if (trimmedPhone) {
      const check = validatePromptPayTarget(trimmedPhone);
      if (!check.valid || check.kind !== promptPayType) {
        showMsg('err', check.message || (promptPayType === 'mobile' ? 'กรุณากรอกเบอร์พร้อมเพย์ 10 หลัก' : 'กรุณากรอกเลขประจำตัว 13 หลัก'));
        return;
      }
      await onSaveSettings({
        ...settings,
        shopName: shopName.trim() || 'ร้านค้าของฉัน',
        promptPayNumber: check.sanitized,
        promptPayName: promptPayName.trim(),
        promptPayType,
        defaultVatEnabled: defaultVat,
      });
      setPromptPayNumber(check.sanitized);
    } else {
      await onSaveSettings({
        ...settings,
        shopName: shopName.trim() || 'ร้านค้าของฉัน',
        promptPayNumber: '',
        promptPayName: promptPayName.trim(),
        promptPayType,
        defaultVatEnabled: defaultVat,
      });
    }
    showMsg('ok', 'บันทึกการตั้งค่าเรียบร้อยแล้ว');
  };

  const handleThemeToggle = async (theme: 'dark' | 'light') => {
    await onSaveSettings({ ...settings, theme });
  };

  const handleHapticToggle = async () => {
    const next = !settings.hapticEnabled;
    await onSaveSettings({ ...settings, hapticEnabled: next });
    if (next) {
      triggerHaptic('action', true);
    }
    showMsg('ok', next ? 'เปิดระบบสั่นเมื่อกดปุ่มแล้ว' : 'ปิดระบบสั่นเมื่อกดปุ่มแล้ว');
  };

  const buildAllTimeReport = (): ReportSummaryExport => {
    const daily = new Map<string, { dateLabel: string; count: number; cashTotal: number; qrTotal: number; mixedTotal: number; total: number }>();
    let subtotalBeforeDiscountTotal = 0, totalRevenue = 0, cashTotal = 0, qrTotal = 0, mixedTotal = 0, discountTotal = 0, vatTotal = 0;
    for (const tx of transactions) {
      subtotalBeforeDiscountTotal += tx.subtotalBeforeDiscount; totalRevenue += tx.netTotal; discountTotal += tx.discountAmount; vatTotal += tx.vatAmount;
      if (tx.paymentMethod === 'cash') cashTotal += tx.netTotal; else if (tx.paymentMethod === 'qr') qrTotal += tx.netTotal; else mixedTotal += tx.netTotal;
      const date = new Date(tx.createdAt); const key = date.toLocaleDateString('en-CA');
      const row = daily.get(key) || { dateLabel: new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }).format(date), count: 0, cashTotal: 0, qrTotal: 0, mixedTotal: 0, total: 0 };
      row.count += 1; row.total += tx.netTotal;
      if (tx.paymentMethod === 'cash') row.cashTotal += tx.netTotal; else if (tx.paymentMethod === 'qr') row.qrTotal += tx.netTotal; else row.mixedTotal += tx.netTotal;
      daily.set(key, row);
    }
    const count = transactions.length; const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const money = (n: number) => Math.round(n * 100) / 100;
    return { referenceCode: 'RPT-' + stamp + '-ALL', generatedAt: new Date().toISOString(), periodLabel: 'ข้อมูลทั้งหมด', shopName: settings.shopName, promptPayNumber: settings.promptPayNumber, subtotalBeforeDiscountTotal: money(subtotalBeforeDiscountTotal), totalRevenue: money(totalRevenue), count, averagePerBill: count ? money(totalRevenue / count) : 0, cashTotal: money(cashTotal), qrTotal: money(qrTotal), mixedTotal: money(mixedTotal), discountTotal: money(discountTotal), vatTotal: money(vatTotal), dailyRows: [...daily.entries()].sort((a, b) => a[0].localeCompare(b[0])).map((entry) => entry[1]), transactions };
  };
  const handleExportHistory = async (kind: 'csv' | 'pdf' | 'png' | 'jpg') => {
    try {
      if (kind === 'csv') exportTransactionsToCSV(transactions);
      else if (kind === 'pdf') exportTransactionsToPDF(transactions);
      else if (kind === 'png') await exportTransactionsToPNG(transactions);
      else await exportTransactionsToJPG(transactions);
      showMsg('ok', 'ส่งออกประวัติเป็น ' + kind.toUpperCase() + ' แล้ว');
    } catch { showMsg('err', 'ไม่สามารถส่งออกประวัติได้'); }
  };
  const handleExportSummary = async (kind: 'csv' | 'pdf' | 'png' | 'jpg') => {
    try {
      const report = buildAllTimeReport();
      if (kind === 'csv') exportReportSummaryToCSV(report);
      else if (kind === 'pdf') downloadReportPDF(report);
      else if (kind === 'png') await downloadReportPNG(report);
      else await downloadReportJPG(report);
      showMsg('ok', 'ส่งออกรายงานสรุปเป็น ' + kind.toUpperCase() + ' แล้ว');
    } catch { showMsg('err', 'ไม่สามารถส่งออกรายงานสรุปได้'); }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const check = validateBackupPayload(parsed);
      if (!check.valid || !check.data) {
        showMsg('err', check.error || 'ไฟล์สำรองข้อมูลไม่ถูกต้อง');
        return;
      }
      await onRestoreBackup(check.data.settings, check.data.transactions);
      setShopName(check.data.settings.shopName);
      setPromptPayNumber(check.data.settings.promptPayNumber);
      setPromptPayName(check.data.settings.promptPayName);
      setPromptPayType(check.data.settings.promptPayType);
      setDefaultVat(check.data.settings.defaultVatEnabled);
      showMsg(
        'ok',
        `นำเข้าข้อมูลสำเร็จ (${check.data.transactions.length} รายการ)`
      );
    } catch {
      showMsg('err', 'ไม่สามารถอ่านไฟล์ JSON ได้ กรุณาตรวจสอบไฟล์สำรอง');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">ตั้งค่า & จัดการข้อมูล</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          กำหนดข้อมูลร้านค้า หมายเลขพร้อมเพย์ ธีมแอป และการสำรองข้อมูล
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs font-bold border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/12 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Shop & PromptPay Form */}
      <form
        onSubmit={(e) => void handleSaveShopConfig(e)}
        className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Store className="h-4 w-4 text-emerald-500" />
          <span>ข้อมูลร้านค้า & พร้อมเพย์</span>
        </div>

        <div>
          <label
            htmlFor="settings-shop-name"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
          >
            ชื่อร้านค้า (แสดงบนใบเสร็จและ QR)
          </label>
          <input
            id="settings-shop-name"
            type="text"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="เช่น ร้านกาแฟสุขใจ"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div>
          <label htmlFor="settings-promptpay-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">ชื่อบัญชีพร้อมเพย์ (แสดงบนหน้าจอ QR)</label>
          <input id="settings-promptpay-name" type="text" value={promptPayName} onChange={(e) => setPromptPayName(e.target.value)} placeholder="ชื่อเจ้าของบัญชี" className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 text-sm font-medium text-slate-900 dark:text-white" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">ประเภทหมายเลขพร้อมเพย์</label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPromptPayType('mobile')} aria-pressed={promptPayType === 'mobile'} className={promptPayType === 'mobile' ? 'min-h-[42px] rounded-xl bg-blue-600 text-white text-xs font-bold' : 'min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold'}>เบอร์โทรศัพท์ 10 หลัก</button>
            <button type="button" onClick={() => setPromptPayType('national_id')} aria-pressed={promptPayType === 'national_id'} className={promptPayType === 'national_id' ? 'min-h-[42px] rounded-xl bg-blue-600 text-white text-xs font-bold' : 'min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold'}>เลขบัตร/ภาษี 13 หลัก</button>
          </div>
        </div>
        <div>
          <label
            htmlFor="settings-promptpay"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
          >
            เบอร์โทรศัพท์พร้อมเพย์ (หรือเลขประจำตัว 13 หลัก)
          </label>
          <input
            id="settings-promptpay"
            type="tel"
            inputMode="numeric"
            value={promptPayNumber}
            onChange={(e) => setPromptPayNumber(e.target.value)}
            placeholder="เช่น 0812345678"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 text-sm font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {promptPayNumber && validatePromptPayTarget(promptPayNumber).valid && validatePromptPayTarget(promptPayNumber).kind === promptPayType && (
            <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
              รูปแบบพร้อมเพย์ถูกต้อง: {formatPromptPayDisplay(promptPayNumber)}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between py-1">
          <div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              เปิด VAT 7% เป็นค่าเริ่มต้น
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              เปิดอัตโนมัติทุกครั้งที่เริ่มคิดเงินรายการใหม่
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDefaultVat((v) => !v)}
            aria-pressed={defaultVat}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-bold transition-colors ${
              defaultVat
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {defaultVat ? 'เปิดอยู่' : 'ปิดอยู่'}
          </button>
        </div>

        <button
          type="submit"
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500"
        >
          <Check className="h-4 w-4" />
          <span>บันทึกการตั้งค่า</span>
        </button>
      </form>

      {/* Theme & PWA Install */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="text-sm font-bold text-slate-900 dark:text-white">รูปแบบหน้าจอ & การตอบสนอง</div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleThemeToggle('dark')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-xs sm:text-sm font-bold transition-all ${
              settings.theme === 'dark'
                ? 'bg-slate-900 text-white border-emerald-500'
                : 'bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            <Moon className="h-4 w-4" />
            <span>โหมดมืด (Dark)</span>
          </button>
          <button
            type="button"
            onClick={() => void handleThemeToggle('light')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-xs sm:text-sm font-bold transition-all ${
              settings.theme === 'light'
                ? 'bg-white text-slate-900 border-emerald-500 shadow-sm'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            <Sun className="h-4 w-4" />
            <span>โหมดสว่าง (Light)</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Vibrate className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                สั่นเมื่อกดปุ่ม (Haptic Feedback)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                สั่นตอบสนองเมื่อแตะปุ่มตัวเลขและปุ่มทำรายการบนมือถือ Android
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleHapticToggle()}
            aria-pressed={settings.hapticEnabled}
            data-haptic="none"
            className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold transition-colors ${
              settings.hapticEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {settings.hapticEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            {settings.voiceEnabled ? <Volume2 className="h-4 w-4 text-emerald-500 mt-0.5" /> : <VolumeX className="h-4 w-4 text-slate-400 mt-0.5" />}
            <div><div className="text-sm font-semibold text-slate-800 dark:text-slate-200">เสียงประกาศหลังบันทึกรับชำระ</div><div className="text-xs text-slate-500 dark:text-slate-400">ประกาศขอบคุณเมื่อบันทึกการรับชำระสำเร็จเท่านั้น</div></div>
          </div>
          <button type="button" aria-pressed={settings.voiceEnabled} onClick={() => void onSaveSettings({ ...settings, voiceEnabled: !settings.voiceEnabled })} className={settings.voiceEnabled ? 'min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold bg-emerald-600 text-white' : 'min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}>{settings.voiceEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}</button>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Volume2 className="h-4 w-4 text-blue-500 mt-0.5" />
            <div><div className="text-sm font-semibold text-slate-800 dark:text-slate-200">เสียงปุ่มเครื่องคิดเลข</div><div className="text-xs text-slate-500 dark:text-slate-400">เสียงคลิกสั้น ๆ เมื่อแตะปุ่มตัวเลขและเครื่องหมาย</div></div>
          </div>
          <button type="button" aria-pressed={settings.soundEnabled} onClick={() => void onSaveSettings({ ...settings, soundEnabled: !settings.soundEnabled })} className={settings.soundEnabled ? 'min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold bg-blue-600 text-white' : 'min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}>{settings.soundEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}</button>
        </div>
      </div>

      {/* Export / Backup / Restore / Clear */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <DatabaseBackup className="h-4 w-4 text-blue-500" />
          <span>สำรอง กู้คืน และส่งออกข้อมูล</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              exportBackupJSON(settings, transactions);
              showMsg('ok', 'สำรองข้อมูล JSON เรียบร้อย');
            }}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white hover:bg-blue-500"
          >
            <Download className="h-4 w-4" />
            <span>สำรองข้อมูล (JSON)</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 sm:col-span-2"
          >
            <Upload className="h-4 w-4" />
            <span>นำเข้าข้อมูลสำรอง (JSON)</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>
        <div className="space-y-3">
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300">ส่งออกประวัติการคิดเงินทั้งหมด</div>
          <div className="grid grid-cols-4 gap-2">
            {(['csv', 'pdf', 'png', 'jpg'] as const).map((kind) => <button key={kind} type="button" disabled={!transactions.length} onClick={() => void handleExportHistory(kind)} className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40">{kind.toUpperCase()}</button>)}
          </div>
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300">ส่งออกรายงานสรุปยอดทั้งหมด</div>
          <div className="grid grid-cols-4 gap-2">
            {(['csv', 'pdf', 'png', 'jpg'] as const).map((kind) => <button key={kind} type="button" disabled={!transactions.length} onClick={() => void handleExportSummary(kind)} className="min-h-[42px] rounded-xl bg-blue-600 text-xs font-bold text-white disabled:opacity-40">{kind.toUpperCase()}</button>)}
          </div>
        </div>

        {/* Clear All History with Confirmation */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          {confirmClear ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                ยืนยันล้างประวัติการคิดเงินทั้งหมด ({transactions.length} รายการ)? การกระทำนี้ไม่สามารถกู้คืนได้หากไม่ได้สำรอง JSON ไว้
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[42px] rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onClearHistory();
                    setConfirmClear(false);
                    showMsg('ok', 'ล้างประวัติการคิดเงินทั้งหมดเรียบร้อย');
                  }}
                  className="min-h-[42px] rounded-xl bg-rose-600 text-white text-xs font-bold"
                >
                  ยืนยันล้างข้อมูล
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={transactions.length === 0}
              onClick={() => setConfirmClear(true)}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" />
              <span>ล้างประวัติทั้งหมด</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
