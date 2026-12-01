export type TabId =
  | 'dashboard'
  | 'products'
  | 'stockIn'
  | 'stockOut'
  | 'scanner'
  | 'history'
  | 'settings';

export type SyncStatus = 'synced' | 'pending';

export interface StockItem {
  partId: string; // SKU-1000, SKU-1001, ...
  category: string;
  parts: string; // Product Name
  serial: string; // Manufacturer serial OR auto-generated PartID-001
  unit: string; // pcs, set, ltr, gal, box, roll, etc.
  currentStocks: number;
  totalStockIn: number;
  totalStockOut: number;
  minStockAlert: number; // default 5
  barcode: string; // optional custom barcode
  updatedAt: string;
  syncStatus: SyncStatus;
}

export interface StockTransaction {
  id: string;
  type: 'IN' | 'OUT';
  partId: string;
  category: string;
  parts: string;
  serial: string;
  unit: string;
  quantity: number;
  date: string; // MM/DD/YYYY
  notes: string;
  createdAt: string;
  syncStatus: SyncStatus;
}

export interface SyncQueueItem {
  id: string;
  action: 'UPSERT_PART' | 'DELETE_PART' | 'STOCK_IN' | 'STOCK_OUT';
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AppSettings {
  gasWebAppUrl: string;
  autoSync: boolean;
  lastSyncedAt: string | null;
  customCategories: string[];
}

export const DEFAULT_CATEGORIES: string[] = [
  'Mechanical',
  'Painter',
  'Tinsmith',
  'Electrical - A/C',
];

export const DEFAULT_UNITS = [
  'pcs',
  'set',
  'ltr',
  'gal',
  'box',
  'roll',
  'pair',
  'btl',
  'can',
  'mtr',
  'kg',
];
