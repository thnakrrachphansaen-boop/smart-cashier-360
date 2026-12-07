import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Calculator, History, Moon, Settings, Sun } from 'lucide-react';
import { CalculatorWorkspace } from './components/CalculatorWorkspace';
import { HistoryView } from './components/HistoryView';
import { PaymentModal } from './components/PaymentModal';
import { OfflineBanner } from './components/PWAInstallButton';
import { ReceiptModal } from './components/ReceiptModal';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import {
  ActiveTab,
  AppSettings,
  BillItem,
  DiscountType,
  PaymentMethod,
  TransactionRecord,
} from './types/cashier';
import {
  calculateBillSummary,
  calculateChangeBreakdown,
  roundMoney,
} from './utils/calculatorEngine';
import { generateTransactionRefNo } from './utils/exportUtils';
import { HapticPattern, setGlobalHapticEnabled, triggerHaptic } from './utils/haptics';
import { playCalculatorKeySound } from './utils/sound';
import { speakPaymentAnnouncement } from './utils/voiceAnnouncement';
import {
  clearAllTransactions,
  DEFAULT_SETTINGS,
  deleteTransactionById,
  loadSettings,
  loadTransactions,
  replaceAllTransactions,
  saveSettings,
  saveTransaction,
} from './utils/storage';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('calculator');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  // Active Calculator Bill State
  const [items, setItems] = useState<BillItem[]>([]);
  const [discountType, setDiscountType] = useState<DiscountType>('amount');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [vatEnabled, setVatEnabled] = useState<boolean>(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('cash');
  const [resetCounter, setResetCounter] = useState<number>(0);

  // Payment & Receipt Modals
  const [paymentModalOpen, setPaymentModalOpen] = useState<boolean>(false);
  const [pendingExprAmount, setPendingExprAmount] = useState<number>(0);
  const [activeTransactionRefNo, setActiveTransactionRefNo] = useState<string>('');
  const [activeReceipt, setActiveReceipt] = useState<TransactionRecord | null>(null);
  const pendingAnnouncementRef = useRef<boolean>(false);

  // Load persisted settings & transactions directly from IndexedDB / localStorage
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [loadedSettings, loadedTxs] = await Promise.all([
          loadSettings(),
          loadTransactions(),
        ]);
        if (!active) return;
        setSettings(loadedSettings);
        setVatEnabled(loadedSettings.defaultVatEnabled);
        setTransactions(loadedTxs);
      } finally {
        if (active) setIsLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Sync Dark / Light theme class and <meta name="theme-color">
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.theme === 'dark' ? '#0B1120' : '#F4F6FA');
    }
  }, [settings.theme]);

  // Sync haptic vibration preference and trigger tactile feedback immediately on button touch
  useEffect(() => {
    setGlobalHapticEnabled(settings.hapticEnabled);
  }, [settings.hapticEnabled]);

  useEffect(() => {
    if (!pendingAnnouncementRef.current || !activeReceipt) return;
    pendingAnnouncementRef.current = false;
    if (settings.voiceEnabled) speakPaymentAnnouncement(activeReceipt.paymentMethod);
  }, [activeReceipt, settings.voiceEnabled]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!settings.soundEnabled) return;
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button:not(:disabled)[data-sound="key"]');
      if (btn) playCalculatorKeySound();
    };
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [settings.soundEnabled]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!settings.hapticEnabled) return;
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button:not(:disabled)') as HTMLElement | null;
      if (!btn) return;
      const mode = btn.dataset.haptic;
      if (mode === 'none') return;
      const pattern: HapticPattern =
        mode === 'operator' || mode === 'action' ? mode : 'tap';
      triggerHaptic(pattern, true);
    };
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [settings.hapticEnabled]);

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleToggleTheme = () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    void handleUpdateSettings({ ...settings, theme: nextTheme });
  };

  const handleAddItem = (item: BillItem) => {
    setItems((prev) => [...prev, item]);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleClearAll = () => {
    setItems([]);
    setDiscountInput('');
    setVatEnabled(settings.defaultVatEnabled);
  };

  const handleSelectMethodAndPay = (method: PaymentMethod, pendingAmount: number) => {
    setSelectedMethod(method);
    setPendingExprAmount(pendingAmount);
    setActiveTransactionRefNo(generateTransactionRefNo(new Date(), transactions));
    setPaymentModalOpen(true);
  };

  const effectiveItemsForPayment = useMemo(() => {
    if (pendingExprAmount > 0) {
      return [
        ...items,
        {
          id: `pending-${Date.now()}`,
          label: items.length > 0 ? `รายการที่ ${items.length + 1}` : 'รายการคิดเงิน',
          amount: pendingExprAmount,
        },
      ];
    }
    return items;
  }, [items, pendingExprAmount]);

  const paymentSummary = useMemo(() => {
    const subtotal = roundMoney(
      effectiveItemsForPayment.reduce((acc, it) => acc + it.amount, 0)
    );
    const numericDiscount = parseFloat(discountInput) || 0;
    return calculateBillSummary(subtotal, discountType, numericDiscount, vatEnabled);
  }, [effectiveItemsForPayment, discountType, discountInput, vatEnabled]);

  const handleConfirmSavePayment = async (paymentData: {
    paymentMethod: PaymentMethod;
    cashReceived: number;
    qrAmount: number;
    totalReceived: number;
    changeAmount: number;
    receiptNo: string;
    createdAt: string;
  }) => {
    const record: TransactionRecord = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      receiptNo: paymentData.receiptNo || generateTransactionRefNo(new Date(), transactions),
      createdAt: paymentData.createdAt || new Date().toISOString(),
      items: effectiveItemsForPayment,
      subtotalBeforeDiscount: paymentSummary.subtotalBeforeDiscount,
      discountType,
      discountValue: parseFloat(discountInput) || 0,
      discountAmount: paymentSummary.discountAmount,
      vatEnabled,
      vatAmount: paymentSummary.vatAmount,
      netTotal: paymentSummary.netTotal,
      paymentMethod: paymentData.paymentMethod,
      cashReceived: paymentData.cashReceived,
      qrAmount: paymentData.qrAmount,
      totalReceived: paymentData.totalReceived,
      changeAmount: paymentData.changeAmount,
      changeBreakdown: calculateChangeBreakdown(paymentData.changeAmount),
      promptPayNumber:
        paymentData.qrAmount > 0 ? settings.promptPayNumber : undefined,
      promptPayName:
        paymentData.qrAmount > 0 ? settings.promptPayName : undefined,
      shopName: settings.shopName,
    };

    const updatedList = await saveTransaction(record);
    setTransactions(updatedList);
    setPaymentModalOpen(false);
    setItems([]);
    setDiscountInput('');
    setPendingExprAmount(0);
    setVatEnabled(settings.defaultVatEnabled);
    setResetCounter((c) => c + 1);
    pendingAnnouncementRef.current = true;
    setActiveReceipt(record);
  };

  const handleDeleteTransaction = async (id: string) => {
    const updated = await deleteTransactionById(id);
    setTransactions(updated);
  };

  const handleRestoreBackup = async (
    nextSettings: AppSettings,
    nextTxs: TransactionRecord[]
  ) => {
    await saveSettings(nextSettings);
    const updatedTxs = await replaceAllTransactions(nextTxs);
    setSettings(nextSettings);
    setVatEnabled(nextSettings.defaultVatEnabled);
    setTransactions(updatedTxs);
  };

  const handleClearHistory = async () => {
    await clearAllTransactions();
    setTransactions([]);
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Calculator }> = [
    { id: 'calculator', label: 'คิดเงิน', icon: Calculator },
    { id: 'history', label: 'ประวัติ', icon: History },
    { id: 'reports', label: 'รายงาน', icon: BarChart3 },
    { id: 'settings', label: 'ตั้งค่า', icon: Settings },
  ];

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-[#F4F6FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-50 transition-colors">
      <OfflineBanner />

      {/* Top Navigation Bar */}
      <header className="shrink-0 border-b border-slate-200 dark:border-slate-800/80 bg-white/85 dark:bg-[#0B1120]/90 backdrop-blur-md pt-safe">
        <div className="mx-auto max-w-6xl px-3 sm:px-6 h-10 sm:h-14 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            className="text-sm sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            SMART CASHIER 360
          </button>

          <nav aria-label="เมนูหลัก" className="hidden md:flex landscape:flex items-center gap-4 lg:gap-6">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[40px] px-1 text-sm font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  activeTab === item.id
                    ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={settings.theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
              className="flex min-h-[36px] sm:min-h-[40px] min-w-[36px] sm:min-w-[40px] items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 px-2.5 sm:px-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {settings.theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4 text-amber-400" />
                  <span className="hidden sm:inline">สว่าง</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-blue-600" />
                  <span className="hidden sm:inline">มืด</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 min-h-0 mx-auto w-full max-w-6xl ${
          activeTab === 'calculator'
            ? 'px-2 sm:px-6 pt-1.5 sm:py-4 pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-4 landscape:pb-2 overflow-hidden flex flex-col'
            : 'px-3.5 sm:px-6 pt-3.5 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-8 landscape:pb-4 overflow-y-auto custom-scrollbar'
        }`}
      >
        {!isLoaded ? (
          <div className="flex h-full items-center justify-center text-sm font-medium text-slate-500 dark:text-slate-400">
            กำลังเตรียมเครื่องคิดเงิน...
          </div>
        ) : (
          <>
            {activeTab === 'calculator' && (
              <CalculatorWorkspace
                items={items}
                onAddItem={handleAddItem}
                onRemoveItem={handleRemoveItem}
                onClearAll={handleClearAll}
                discountType={discountType}
                setDiscountType={setDiscountType}
                discountInput={discountInput}
                setDiscountInput={setDiscountInput}
                vatEnabled={vatEnabled}
                setVatEnabled={setVatEnabled}
                selectedMethod={selectedMethod}
                onSelectMethodAndPay={handleSelectMethodAndPay}
                resetCounter={resetCounter}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                transactions={transactions}
                onOpenReceipt={(tx) => setActiveReceipt(tx)}
                onDeleteTransaction={handleDeleteTransaction}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                transactions={transactions}
                settings={settings}
                onOpenReceipt={(tx) => setActiveReceipt(tx)}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                transactions={transactions}
                onSaveSettings={handleUpdateSettings}
                onRestoreBackup={handleRestoreBackup}
                onClearHistory={handleClearHistory}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation (< 10% viewport height) */}
      <nav
        aria-label="แถบนำทางมือถือ"
        className="md:hidden landscape:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-4 h-[52px] items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] transition-colors ${
                  active
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.4 : 2} />
                <span className="text-[10px] font-bold tracking-tight mt-0.5 whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Payment & Change / QR Modal */}
      <PaymentModal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        initialMethod={selectedMethod}
        transactionRefNo={activeTransactionRefNo}
        summary={paymentSummary}
        settings={settings}
        onUpdatePromptPayNumber={async (phone) => {
          await handleUpdateSettings({ ...settings, promptPayNumber: phone });
        }}
        onConfirmSave={handleConfirmSavePayment}
      />

      {/* Receipt Modal */}
      <ReceiptModal
        transaction={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
}
