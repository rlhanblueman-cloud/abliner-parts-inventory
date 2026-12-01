import {
  AppSettings,
  DEFAULT_CATEGORIES,
  StockItem,
  StockTransaction,
  SyncQueueItem,
} from '../types/inventory';
import {
  generateNextFallbackSerial,
  generateNextPartId,
  getTodayMMDDYYYY,
  roundQty,
} from '../utils/formatters';

const DB_NAME = 'abliner_parts_inventory_db';
const DB_VERSION = 1;

const STORES = {
  STOCKS: 'stocks',
  STOCK_IN: 'stockIn',
  STOCK_OUT: 'stockOut',
  SYNC_QUEUE: 'syncQueue',
  SETTINGS: 'settings',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.STOCKS)) {
        const stocksStore = db.createObjectStore(STORES.STOCKS, { keyPath: 'partId' });
        stocksStore.createIndex('category', 'category', { unique: false });
        stocksStore.createIndex('serial', 'serial', { unique: false });
        stocksStore.createIndex('barcode', 'barcode', { unique: false });
        stocksStore.createIndex('parts', 'parts', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.STOCK_IN)) {
        const inStore = db.createObjectStore(STORES.STOCK_IN, { keyPath: 'id' });
        inStore.createIndex('partId', 'partId', { unique: false });
        inStore.createIndex('date', 'date', { unique: false });
        inStore.createIndex('syncStatus', 'syncStatus', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.STOCK_OUT)) {
        const outStore = db.createObjectStore(STORES.STOCK_OUT, { keyPath: 'id' });
        outStore.createIndex('partId', 'partId', { unique: false });
        outStore.createIndex('date', 'date', { unique: false });
        outStore.createIndex('syncStatus', 'syncStatus', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
        db.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_SETTINGS: AppSettings = {
  gasWebAppUrl: '',
  autoSync: true,
  lastSyncedAt: null,
  customCategories: DEFAULT_CATEGORIES,
};

export async function getAllStocks(): Promise<StockItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.STOCKS, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.STOCKS).getAll());
  return (items as StockItem[]).sort((a, b) => a.partId.localeCompare(b.partId, undefined, { numeric: true }));
}

export async function getAllStockIn(): Promise<StockTransaction[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.STOCK_IN, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.STOCK_IN).getAll());
  return (items as StockTransaction[]).map((item) => ({ ...item, type: 'IN' }));
}

export async function getAllStockOut(): Promise<StockTransaction[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.STOCK_OUT, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.STOCK_OUT).getAll());
  return (items as StockTransaction[]).map((item) => ({ ...item, type: 'OUT' }));
}

export async function getSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SYNC_QUEUE, 'readonly');
  const items = await reqToPromise(tx.objectStore(STORES.SYNC_QUEUE).getAll());
  return items as SyncQueueItem[];
}

export async function getSettings(): Promise<AppSettings> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SETTINGS, 'readonly');
  const record = await reqToPromise(tx.objectStore(STORES.SETTINGS).get('app_settings'));
  if (!record || !record.value) {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(record.value as Partial<AppSettings>),
    customCategories: [...DEFAULT_CATEGORIES],
  };
}

export async function saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next: AppSettings = {
    ...current,
    ...partial,
  };
  const db = await openDatabase();
  const tx = db.transaction(STORES.SETTINGS, 'readwrite');
  tx.objectStore(STORES.SETTINGS).put({ key: 'app_settings', value: next });
  await txDone(tx);
  return next;
}

export interface UpsertStockInput {
  partId?: string;
  category: string;
  parts: string;
  serial?: string;
  unit: string;
  currentStocks: number;
  totalStockIn?: number;
  totalStockOut?: number;
  minStockAlert: number;
  barcode?: string;
}

export async function upsertStock(input: UpsertStockInput, isEdit = false): Promise<StockItem> {
  const existingStocks = await getAllStocks();
  const trimmedPartId = input.partId?.trim() || generateNextPartId(existingStocks);
  const existing = existingStocks.find((s) => s.partId === trimmedPartId);

  const trimmedSerial = input.serial?.trim() || '';
  const finalSerial = trimmedSerial
    ? trimmedSerial
    : generateNextFallbackSerial(existingStocks, isEdit ? trimmedPartId : undefined);

  const currentQty = roundQty(Math.max(0, Number(input.currentStocks) || 0));
  const totalIn =
    input.totalStockIn !== undefined
      ? roundQty(Math.max(0, Number(input.totalStockIn) || 0))
      : existing
      ? existing.totalStockIn
      : currentQty;
  const totalOut =
    input.totalStockOut !== undefined
      ? roundQty(Math.max(0, Number(input.totalStockOut) || 0))
      : existing
      ? existing.totalStockOut
      : 0;

  const item: StockItem = {
    partId: trimmedPartId,
    category: input.category.trim() || DEFAULT_CATEGORIES[0],
    parts: input.parts.trim(),
    serial: finalSerial,
    unit: input.unit.trim() || 'pcs',
    currentStocks: currentQty,
    totalStockIn: totalIn,
    totalStockOut: totalOut,
    minStockAlert: roundQty(Math.max(0, Number(input.minStockAlert) || 0)),
    barcode: input.barcode?.trim() || '',
    updatedAt: new Date().toISOString(),
    syncStatus: 'pending',
  };

  const db = await openDatabase();
  const tx = db.transaction([STORES.STOCKS, STORES.SYNC_QUEUE], 'readwrite');
  tx.objectStore(STORES.STOCKS).put(item);
  tx.objectStore(STORES.SYNC_QUEUE).put({
    id: makeId(),
    action: 'UPSERT_PART',
    payload: item as unknown as Record<string, unknown>,
    createdAt: new Date().toISOString(),
  } satisfies SyncQueueItem);

  // If adding a brand new product with initial stock > 0, optionally record initial Stock IN?
  // Wait: Keep Stocks direct so initial stock is respected, or let user use Stock IN when receiving deliveries.
  await txDone(tx);
  return item;
}

export async function deleteStock(partId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.STOCKS, STORES.SYNC_QUEUE], 'readwrite');
  tx.objectStore(STORES.STOCKS).delete(partId);
  tx.objectStore(STORES.SYNC_QUEUE).put({
    id: makeId(),
    action: 'DELETE_PART',
    payload: { partId },
    createdAt: new Date().toISOString(),
  } satisfies SyncQueueItem);
  await txDone(tx);
}

export async function recordStockIn(params: {
  partId: string;
  quantity: number;
  date?: string;
  notes?: string;
}): Promise<{ stock: StockItem; transaction: StockTransaction }> {
  const qty = roundQty(Number(params.quantity));
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Quantity must be greater than 0.');
  }

  const db = await openDatabase();
  const tx = db.transaction([STORES.STOCKS, STORES.STOCK_IN, STORES.SYNC_QUEUE], 'readwrite');
  const stocksStore = tx.objectStore(STORES.STOCKS);
  const existing = (await reqToPromise(stocksStore.get(params.partId))) as StockItem | undefined;

  if (!existing) {
    throw new Error(`Part ${params.partId} not found in inventory.`);
  }

  const nowIso = new Date().toISOString();
  const updatedStock: StockItem = {
    ...existing,
    currentStocks: roundQty(existing.currentStocks + qty),
    totalStockIn: roundQty(existing.totalStockIn + qty),
    updatedAt: nowIso,
    syncStatus: 'pending',
  };

  const transaction: StockTransaction = {
    id: makeId(),
    type: 'IN',
    partId: existing.partId,
    category: existing.category,
    parts: existing.parts,
    serial: existing.serial,
    unit: existing.unit,
    quantity: qty,
    date: params.date?.trim() || getTodayMMDDYYYY(),
    notes: params.notes?.trim() || '',
    createdAt: nowIso,
    syncStatus: 'pending',
  };

  stocksStore.put(updatedStock);
  tx.objectStore(STORES.STOCK_IN).put(transaction);
  tx.objectStore(STORES.SYNC_QUEUE).put({
    id: makeId(),
    action: 'STOCK_IN',
    payload: transaction as unknown as Record<string, unknown>,
    createdAt: nowIso,
  } satisfies SyncQueueItem);

  await txDone(tx);
  return { stock: updatedStock, transaction };
}

export async function recordStockOut(params: {
  partId: string;
  quantity: number;
  date?: string;
  notes?: string;
}): Promise<{ stock: StockItem; transaction: StockTransaction }> {
  const qty = roundQty(Number(params.quantity));
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Quantity must be greater than 0.');
  }

  const db = await openDatabase();
  const tx = db.transaction([STORES.STOCKS, STORES.STOCK_OUT, STORES.SYNC_QUEUE], 'readwrite');
  const stocksStore = tx.objectStore(STORES.STOCKS);
  const existing = (await reqToPromise(stocksStore.get(params.partId))) as StockItem | undefined;

  if (!existing) {
    throw new Error(`Part ${params.partId} not found in inventory.`);
  }

  if (qty > existing.currentStocks) {
    throw new Error(
      `Insufficient stock! Available: ${existing.currentStocks} ${existing.unit}. Current Stocks cannot become negative.`
    );
  }

  const nowIso = new Date().toISOString();
  const nextCurrent = roundQty(existing.currentStocks - qty);
  if (nextCurrent < 0) {
    throw new Error('Current Stocks cannot become negative.');
  }

  const updatedStock: StockItem = {
    ...existing,
    currentStocks: nextCurrent,
    totalStockOut: roundQty(existing.totalStockOut + qty),
    updatedAt: nowIso,
    syncStatus: 'pending',
  };

  const transaction: StockTransaction = {
    id: makeId(),
    type: 'OUT',
    partId: existing.partId,
    category: existing.category,
    parts: existing.parts,
    serial: existing.serial,
    unit: existing.unit,
    quantity: qty,
    date: params.date?.trim() || getTodayMMDDYYYY(),
    notes: params.notes?.trim() || '',
    createdAt: nowIso,
    syncStatus: 'pending',
  };

  stocksStore.put(updatedStock);
  tx.objectStore(STORES.STOCK_OUT).put(transaction);
  tx.objectStore(STORES.SYNC_QUEUE).put({
    id: makeId(),
    action: 'STOCK_OUT',
    payload: transaction as unknown as Record<string, unknown>,
    createdAt: nowIso,
  } satisfies SyncQueueItem);

  await txDone(tx);
  return { stock: updatedStock, transaction };
}

export async function replaceAllInventoryData(data: {
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
  markSynced?: boolean;
}): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.STOCKS, STORES.STOCK_IN, STORES.STOCK_OUT, STORES.SYNC_QUEUE],
    'readwrite'
  );

  const stocksStore = tx.objectStore(STORES.STOCKS);
  const inStore = tx.objectStore(STORES.STOCK_IN);
  const outStore = tx.objectStore(STORES.STOCK_OUT);
  const queueStore = tx.objectStore(STORES.SYNC_QUEUE);

  stocksStore.clear();
  inStore.clear();
  outStore.clear();
  queueStore.clear();

  const status = data.markSynced ? 'synced' : 'pending';
  const nowIso = new Date().toISOString();

  // Ensure auto-generated unique PartIDs/Serials so no row is overwritten
  const normalizedStocks: StockItem[] = [];
  const seenPartIds = new Set<string>();
  for (const raw of data.stocks) {
    let partId = raw.partId?.trim() || '';
    if (!partId || seenPartIds.has(partId.toLowerCase())) {
      partId = generateNextPartId(normalizedStocks);
    }
    seenPartIds.add(partId.toLowerCase());

    const serial = raw.serial?.trim() || generateNextFallbackSerial(normalizedStocks);
    const item: StockItem = {
      partId,
      category: raw.category?.trim() || DEFAULT_CATEGORIES[0],
      parts: raw.parts?.trim() || partId,
      serial,
      unit: raw.unit?.trim() || 'pcs',
      currentStocks: roundQty(Math.max(0, Number(raw.currentStocks) || 0)),
      totalStockIn: roundQty(Math.max(0, Number(raw.totalStockIn) || 0)),
      totalStockOut: roundQty(Math.max(0, Number(raw.totalStockOut) || 0)),
      minStockAlert: roundQty(Math.max(0, Number(raw.minStockAlert ?? 5))),
      barcode: raw.barcode?.trim() || '',
      updatedAt: raw.updatedAt || nowIso,
      syncStatus: status,
    };
    normalizedStocks.push(item);
    stocksStore.put(item);
  }

  for (const raw of data.stockIn) {
    const record: StockTransaction = {
      id: raw.id || makeId(),
      type: 'IN',
      partId: raw.partId?.trim() || '',
      category: raw.category?.trim() || '',
      parts: raw.parts?.trim() || '',
      serial: raw.serial?.trim() || '',
      unit: raw.unit?.trim() || 'pcs',
      quantity: roundQty(Number(raw.quantity) || 0),
      date: raw.date?.trim() || getTodayMMDDYYYY(),
      notes: raw.notes?.trim() || '',
      createdAt: raw.createdAt || nowIso,
      syncStatus: status,
    };
    inStore.put(record);
  }

  for (const raw of data.stockOut) {
    const record: StockTransaction = {
      id: raw.id || makeId(),
      type: 'OUT',
      partId: raw.partId?.trim() || '',
      category: raw.category?.trim() || '',
      parts: raw.parts?.trim() || '',
      serial: raw.serial?.trim() || '',
      unit: raw.unit?.trim() || 'pcs',
      quantity: roundQty(Number(raw.quantity) || 0),
      date: raw.date?.trim() || getTodayMMDDYYYY(),
      notes: raw.notes?.trim() || '',
      createdAt: raw.createdAt || nowIso,
      syncStatus: status,
    };
    outStore.put(record);
  }

  await txDone(tx);
}

export async function markAllSynced(): Promise<string> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.STOCKS, STORES.STOCK_IN, STORES.STOCK_OUT, STORES.SYNC_QUEUE],
    'readwrite'
  );

  const stocksStore = tx.objectStore(STORES.STOCKS);
  const inStore = tx.objectStore(STORES.STOCK_IN);
  const outStore = tx.objectStore(STORES.STOCK_OUT);

  const [stocks, ins, outs] = await Promise.all([
    reqToPromise(stocksStore.getAll()) as Promise<StockItem[]>,
    reqToPromise(inStore.getAll()) as Promise<StockTransaction[]>,
    reqToPromise(outStore.getAll()) as Promise<StockTransaction[]>,
  ]);

  for (const item of stocks) {
    if (item.syncStatus !== 'synced') {
      stocksStore.put({ ...item, syncStatus: 'synced' });
    }
  }
  for (const item of ins) {
    if (item.syncStatus !== 'synced') {
      inStore.put({ ...item, syncStatus: 'synced' });
    }
  }
  for (const item of outs) {
    if (item.syncStatus !== 'synced') {
      outStore.put({ ...item, syncStatus: 'synced' });
    }
  }

  tx.objectStore(STORES.SYNC_QUEUE).clear();
  await txDone(tx);

  const syncedAt = new Date().toISOString();
  await saveSettings({ lastSyncedAt: syncedAt });
  return syncedAt;
}
