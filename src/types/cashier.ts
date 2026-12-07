export type PaymentMethod = 'cash' | 'qr' | 'mixed';

export type DiscountType = 'amount' | 'percent';

export type ThemeMode = 'dark' | 'light';

export type PromptPayType = 'mobile' | 'national_id';

export type ActiveTab = 'calculator' | 'history' | 'reports' | 'settings';

export interface BillItem {
  id: string;
  label: string;
  expression?: string;
  amount: number;
}

export interface ChangeDenomination {
  value: number;
  label: string;
  unit: 'ใบ' | 'เหรียญ';
  type: 'banknote' | 'coin';
  count: number;
}

export interface TransactionRecord {
  id: string;
  receiptNo: string;
  createdAt: string; // ISO 8601
  items: BillItem[];
  subtotalBeforeDiscount: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  vatEnabled: boolean;
  vatAmount: number;
  netTotal: number;
  paymentMethod: PaymentMethod;
  cashReceived: number;
  qrAmount: number;
  totalReceived: number;
  changeAmount: number;
  changeBreakdown: ChangeDenomination[];
  promptPayNumber?: string;
  promptPayName?: string;
  shopName: string;
}

export interface AppSettings {
  shopName: string;
  promptPayNumber: string;
  promptPayName: string;
  promptPayType: PromptPayType;
  voiceEnabled: boolean;
  soundEnabled: boolean;
  defaultVatEnabled: boolean;
  theme: ThemeMode;
  hapticEnabled: boolean;
}

export interface BackupPayload {
  app: 'SMART_CASHIER_360';
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  transactions: TransactionRecord[];
}
