import React, { useRef, useState } from 'react';
import {
  Check,
  DatabaseBackup,
  Download,
  Moon,
  Store,
  Sun,
  Trash2,
  Upload,
  Vibrate,
} from 'lucide-react';
import { AppSettings, TransactionRecord } from '../types/cashier';
import { exportBackupJSON, exportTransactionsToCSV } from '../utils/exportUtils';
import { triggerHaptic } from '../utils/haptics';
import { formatPromptPayDisplay, validatePromptPayTarget } from '../utils/promptPay';
import { validateBackupPayload } from '../utils/storage';
import { PWAInstallButton } from './PWAInstallButton';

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
      if (!check.valid) {
        showMsg('err', check.message || 'หมายเลขพร้อมเพย์ไม่ถูกต้อง');
        return;
      }
      await onSaveSettings({
        ...settings,
        shopName: shopName.trim() || 'ร้านค้าของฉัน',
        promptPayNumber: check.sanitized,
        defaultVatEnabled: defaultVat,
      });
      setPromptPayNumber(check.sanitized);
    } else {
      await onSaveSettings({
        ...settings,
        shopName: shopName.trim() || 'ร้านค้าของฉัน',
        promptPayNumber: '',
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
          {promptPayNumber && validatePromptPayTarget(promptPayNumber).valid && (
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
        <div className="text-sm font-bold text-slate-900 dark:text-white">รูปแบบหน้าจอ & แอปมือถือ</div>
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

        <PWAInstallButton variant="full" />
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
            disabled={transactions.length === 0}
            onClick={() => exportTransactionsToCSV(transactions)}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-4 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            <span>ส่งออกประวัติเป็น CSV</span>
          </button>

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
