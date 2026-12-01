import { StockItem } from '../types/inventory';

/**
 * Prevents IEEE-754 floating point inaccuracies (e.g. 0.1 + 0.2 = 0.30000000000000004)
 */
export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/**
 * Formats quantities cleanly without trailing zeros (e.g. 5.0 -> "5", 0.5 -> "0.5")
 */
export function formatQty(value: number): string {
  const rounded = roundQty(value);
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

/**
 * Returns today's date formatted as MM/DD/YYYY
 */
export function getTodayMMDDYYYY(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

/**
 * Converts YYYY-MM-DD (HTML date input) to MM/DD/YYYY
 */
export function isoInputToMMDDYYYY(isoDate: string): string {
  if (!isoDate) return getTodayMMDDYYYY();
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[2]}/${match[3]}/${match[1]}`;
}

/**
 * Converts MM/DD/YYYY to YYYY-MM-DD (for HTML date input)
 */
export function mmddyyyyToIsoInput(mmddyyyy: string): string {
  if (!mmddyyyy) return '';
  const match = mmddyyyy.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return '';
  const mm = match[1].padStart(2, '0');
  const dd = match[2].padStart(2, '0');
  return `${match[3]}-${mm}-${dd}`;
}

/**
 * Normalizes various date strings (Excel serial, ISO, MM/DD/YYYY) into MM/DD/YYYY
 */
export function normalizeDateToMMDDYYYY(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') {
    return getTodayMMDDYYYY();
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date epoch (Dec 30, 1899)
    const utcDays = Math.floor(raw - 25569);
    const utcDate = new Date(utcDays * 86400 * 1000);
    if (!isNaN(utcDate.getTime())) {
      const mm = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(utcDate.getUTCDate()).padStart(2, '0');
      const yyyy = utcDate.getUTCFullYear();
      return `${mm}/${dd}/${yyyy}`;
    }
  }
  const str = String(raw).trim();
  // Already MM/DD/YYYY
  const mdy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdy) {
    return `${mdy[1].padStart(2, '0')}/${mdy[2].padStart(2, '0')}/${mdy[3]}`;
  }
  // YYYY-MM-DD
  const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    return `${ymd[2].padStart(2, '0')}/${ymd[3].padStart(2, '0')}/${ymd[1]}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    const yyyy = parsed.getFullYear();
    return `${mm}/${dd}/${yyyy}`;
  }
  return str;
}

/**
 * Returns timestamp in ms for sorting MM/DD/YYYY dates
 */
export function parseDateTimestamp(mmddyyyy: string, fallbackIso?: string): number {
  const match = mmddyyyy?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    return new Date(Number(match[3]), Number(match[1]) - 1, Number(match[2])).getTime();
  }
  if (fallbackIso) {
    const t = Date.parse(fallbackIso);
    if (!isNaN(t)) return t;
  }
  return 0;
}

/**
 * Scans all existing products and generates the lowest available SKU-XXXX starting from SKU-1000
 * (reusing deleted SKU numbers if any).
 */
export function generateNextPartId(existingStocks: StockItem[]): string {
  const usedNumbers = new Set<number>();
  for (const item of existingStocks) {
    const match = item.partId?.trim().match(/^SKU-(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= 1000) {
        usedNumbers.add(num);
      }
    }
  }
  let candidate = 1000;
  while (usedNumbers.has(candidate)) {
    candidate++;
  }
  return `SKU-${candidate}`;
}

/**
 * Scans all existing PartID-XXX values and generates the lowest available PartID-001, PartID-002, ...
 * (zero-padded to 3 digits, reusing deleted PartID-XXX numbers if any).
 */
export function generateNextFallbackSerial(
  existingStocks: StockItem[],
  excludePartId?: string
): string {
  const usedNumbers = new Set<number>();
  for (const item of existingStocks) {
    if (excludePartId && item.partId === excludePartId) continue;
    const match = item.serial?.trim().match(/^PartID-(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= 1) {
        usedNumbers.add(num);
      }
    }
  }
  let candidate = 1;
  while (usedNumbers.has(candidate)) {
    candidate++;
  }
  return `PartID-${String(candidate).padStart(3, '0')}`;
}

/**
 * Matches a scanned or manually entered code against PartID, Serial, OR Barcode.
 */
export function findProductByCode(stocks: StockItem[], rawCode: string): StockItem | undefined {
  const code = rawCode.trim().toLowerCase();
  if (!code) return undefined;
  return stocks.find(
    (item) =>
      item.partId.trim().toLowerCase() === code ||
      item.serial.trim().toLowerCase() === code ||
      (item.barcode && item.barcode.trim().toLowerCase() === code)
  );
}

/**
 * Formats an ISO timestamp for user display
 */
export function formatLastSynced(iso: string | null): string {
  if (!iso) return 'Never synced';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Never synced';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
