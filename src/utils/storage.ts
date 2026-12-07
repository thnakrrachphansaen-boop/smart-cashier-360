import { AppSettings, BackupPayload, TransactionRecord } from '../types/cashier';

const DB_NAME = 'SmartCashier360DB';
const DB_VERSION = 1;
const STORE_TX = 'transactions';
const STORE_META = 'meta';

const LS_TX_KEY = 'sc360_transactions_v1';
const LS_SETTINGS_KEY = 'sc360_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  shopName: 'ร้านค้าของฉัน',
  promptPayNumber: '',
  promptPayName: '',
  promptPayType: 'mobile',
  voiceEnabled: true,
  soundEnabled: false,
  defaultVatEnabled: false,
  theme: 'dark',
  hapticEnabled: true,
};

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_TX)) {
          const store = db.createObjectStore(STORE_TX, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLocalTransactions(): TransactionRecord[] {
  try {
    const raw = localStorage.getItem(LS_TX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTransactions(txs: TransactionRecord[]): void {
  try {
    localStorage.setItem(LS_TX_KEY, JSON.stringify(txs));
  } catch {
    // Ignore quota errors gracefully
  }
}

function loadLegacyVoicePreference(): boolean {
  try {
    return localStorage.getItem('sc360_voice_enabled_v1') !== 'false';
  } catch {
    return true;
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const legacyVoiceEnabled = loadLegacyVoicePreference();
  try {
    const db = await openDatabase();
    if (db) {
      const fromIdb = await new Promise<AppSettings | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_META, 'readonly');
          const req = tx.objectStore(STORE_META).get('settings');
          req.onsuccess = () => resolve(req.result?.value ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (fromIdb) {
        const merged = { ...DEFAULT_SETTINGS, ...fromIdb };
        if (typeof fromIdb.voiceEnabled !== 'boolean') merged.voiceEnabled = legacyVoiceEnabled;
        if (typeof fromIdb.promptPayType !== 'string') {
          merged.promptPayType = (String(fromIdb.promptPayNumber || '').replace(/[^0-9]/g, '').length === 13) ? 'national_id' : 'mobile';
        }
        return merged;
      }
    }
  } catch {
    // Fall back to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AppSettings>;
      const merged = { ...DEFAULT_SETTINGS, ...saved };
      if (typeof saved.voiceEnabled !== 'boolean') merged.voiceEnabled = legacyVoiceEnabled;
      if (typeof saved.promptPayType !== 'string') {
        merged.promptPayType = (String(saved.promptPayNumber || '').replace(/[^0-9]/g, '').length === 13) ? 'national_id' : 'mobile';
      }
      return merged;
    }
  } catch {
    // Ignore
  }
  return { ...DEFAULT_SETTINGS, voiceEnabled: legacyVoiceEnabled };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }

  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: 'settings', value: settings });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadTransactions(): Promise<TransactionRecord[]> {
  const sortDesc = (arr: TransactionRecord[]) =>
    [...arr].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  try {
    const db = await openDatabase();
    if (db) {
      const fromIdb = await new Promise<TransactionRecord[] | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_TX, 'readonly');
          const req = tx.objectStore(STORE_TX).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });

      if (fromIdb && fromIdb.length > 0) {
        const sorted = sortDesc(fromIdb);
        writeLocalTransactions(sorted);
        return sorted;
      }
    }
  } catch {
    // Fallback
  }

  return sortDesc(readLocalTransactions());
}

export async function saveTransaction(record: TransactionRecord): Promise<TransactionRecord[]> {
  const existing = await loadTransactions();
  const updated = [record, ...existing.filter((item) => item.id !== record.id)];
  writeLocalTransactions(updated);

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        tx.objectStore(STORE_TX).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return updated;
}

export async function deleteTransactionById(id: string): Promise<TransactionRecord[]> {
  const existing = await loadTransactions();
  const updated = existing.filter((item) => item.id !== id);
  writeLocalTransactions(updated);

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        tx.objectStore(STORE_TX).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return updated;
}

export async function clearAllTransactions(): Promise<void> {
  writeLocalTransactions([]);
  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        tx.objectStore(STORE_TX).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export async function replaceAllTransactions(records: TransactionRecord[]): Promise<TransactionRecord[]> {
  const sorted = [...records].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeLocalTransactions(sorted);

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        const store = tx.objectStore(STORE_TX);
        store.clear();
        for (const rec of sorted) {
          store.put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return sorted;
}

export function validateBackupPayload(raw: unknown): {
  valid: boolean;
  data?: BackupPayload;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'ไฟล์สำรองข้อมูลไม่ถูกต้อง (ไม่ใช่ JSON object)' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== 'SMART_CASHIER_360' || !Array.isArray(obj.transactions)) {
    return { valid: false, error: 'ไฟล์นี้ไม่ใช่ข้อมูลสำรองของ SMART CASHIER 360' };
  }

  const validTxs: TransactionRecord[] = [];
  for (const item of obj.transactions) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.id === 'string' &&
      typeof rec.createdAt === 'string' &&
      typeof rec.netTotal === 'number' &&
      typeof rec.paymentMethod === 'string'
    ) {
      validTxs.push({
        id: rec.id,
        receiptNo: typeof rec.receiptNo === 'string' ? rec.receiptNo : rec.id.slice(0, 8).toUpperCase(),
        createdAt: rec.createdAt,
        items: Array.isArray(rec.items) ? rec.items : [],
        subtotalBeforeDiscount: Number(rec.subtotalBeforeDiscount) || 0,
        discountType: rec.discountType === 'percent' ? 'percent' : 'amount',
        discountValue: Number(rec.discountValue) || 0,
        discountAmount: Number(rec.discountAmount) || 0,
        vatEnabled: Boolean(rec.vatEnabled),
        vatAmount: Number(rec.vatAmount) || 0,
        netTotal: Number(rec.netTotal) || 0,
        paymentMethod:
          rec.paymentMethod === 'qr' || rec.paymentMethod === 'mixed' ? rec.paymentMethod : 'cash',
        cashReceived: Number(rec.cashReceived) || 0,
        qrAmount: Number(rec.qrAmount) || 0,
        totalReceived: Number(rec.totalReceived) || 0,
        changeAmount: Number(rec.changeAmount) || 0,
        changeBreakdown: Array.isArray(rec.changeBreakdown) ? rec.changeBreakdown : [],
        promptPayNumber: typeof rec.promptPayNumber === 'string' ? rec.promptPayNumber : undefined,
        promptPayName: typeof rec.promptPayName === 'string' ? rec.promptPayName : undefined,
        shopName: typeof rec.shopName === 'string' ? rec.shopName : 'ร้านค้าของฉัน',
      });
    }
  }

  const rawSettings = (obj.settings && typeof obj.settings === 'object' ? obj.settings : {}) as Record<
    string,
    unknown
  >;

  const settings: AppSettings = {
    shopName:
      typeof rawSettings.shopName === 'string' && rawSettings.shopName.trim()
        ? rawSettings.shopName
        : DEFAULT_SETTINGS.shopName,
    promptPayNumber: typeof rawSettings.promptPayNumber === 'string' ? rawSettings.promptPayNumber : '',
    promptPayName: typeof rawSettings.promptPayName === 'string' ? rawSettings.promptPayName : '',
    promptPayType: rawSettings.promptPayType === 'national_id' || (!rawSettings.promptPayType && typeof rawSettings.promptPayNumber === 'string' && rawSettings.promptPayNumber.replace(/[^0-9]/g, '').length === 13) ? 'national_id' : 'mobile',
    voiceEnabled: rawSettings.voiceEnabled !== false,
    soundEnabled: Boolean(rawSettings.soundEnabled),
    defaultVatEnabled: Boolean(rawSettings.defaultVatEnabled),
    theme: rawSettings.theme === 'light' ? 'light' : 'dark',
    hapticEnabled: rawSettings.hapticEnabled !== false,
  };

  return {
    valid: true,
    data: {
      app: 'SMART_CASHIER_360',
      version: 1,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      settings,
      transactions: validTxs,
    },
  };
}

