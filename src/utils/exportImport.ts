import * as XLSX from 'xlsx';
import { AppSettings, StockItem, StockTransaction } from '../types/inventory';
import { parseStocksRows, parseTransactionRows } from './googleSheetsSync';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dateStamp(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function exportDatabaseToJson(data: {
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
  settings: AppSettings;
}) {
  const payload = {
    app: 'ABLINER PARTS INVENTORY',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    stocks: data.stocks,
    stockIn: data.stockIn,
    stockOut: data.stockOut,
    settings: {
      customCategories: data.settings.customCategories,
      autoSync: data.settings.autoSync,
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `abliner-inventory-backup-${dateStamp()}.json`);
}

export async function parseJsonBackupFile(file: File): Promise<{
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
}> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON backup file.');
  }
  const stocks = parseStocksRows(Array.isArray(parsed.stocks) ? parsed.stocks : []);
  const stockIn = parseTransactionRows(Array.isArray(parsed.stockIn) ? parsed.stockIn : [], 'IN');
  const stockOut = parseTransactionRows(Array.isArray(parsed.stockOut) ? parsed.stockOut : [], 'OUT');
  return { stocks, stockIn, stockOut };
}

export function exportDatabaseToXlsx(data: {
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
}) {
  const wb = XLSX.utils.book_new();

  const stocksRows = data.stocks.map((s) => ({
    PartID: s.partId,
    Category: s.category,
    Parts: s.parts,
    Serial: s.serial,
    Unit: s.unit,
    'Current Stocks': s.currentStocks,
    'Total Stock IN': s.totalStockIn,
    'Total Stock OUT': s.totalStockOut,
    'Minimum Stock Alert': s.minStockAlert,
    Barcode: s.barcode,
  }));

  const stockInRows = data.stockIn.map((t) => ({
    PartID: t.partId,
    Category: t.category,
    Parts: t.parts,
    Serial: t.serial,
    Unit: t.unit,
    Quantity: t.quantity,
    Date: t.date,
    Notes: t.notes,
  }));

  const stockOutRows = data.stockOut.map((t) => ({
    PartID: t.partId,
    Category: t.category,
    Parts: t.parts,
    Serial: t.serial,
    Unit: t.unit,
    Quantity: t.quantity,
    Date: t.date,
    Notes: t.notes,
  }));

  const wsStocks = XLSX.utils.json_to_sheet(
    stocksRows.length > 0
      ? stocksRows
      : [
          {
            PartID: '',
            Category: '',
            Parts: '',
            Serial: '',
            Unit: '',
            'Current Stocks': '',
            'Total Stock IN': '',
            'Total Stock OUT': '',
            'Minimum Stock Alert': '',
            Barcode: '',
          },
        ]
  );

  const wsIn = XLSX.utils.json_to_sheet(
    stockInRows.length > 0
      ? stockInRows
      : [{ PartID: '', Category: '', Parts: '', Serial: '', Unit: '', Quantity: '', Date: '', Notes: '' }]
  );

  const wsOut = XLSX.utils.json_to_sheet(
    stockOutRows.length > 0
      ? stockOutRows
      : [{ PartID: '', Category: '', Parts: '', Serial: '', Unit: '', Quantity: '', Date: '', Notes: '' }]
  );

  XLSX.utils.book_append_sheet(wb, wsStocks, 'Stocks');
  XLSX.utils.book_append_sheet(wb, wsIn, 'Stock IN');
  XLSX.utils.book_append_sheet(wb, wsOut, 'Stock OUT');

  XLSX.writeFile(wb, `abliner-inventory-${dateStamp()}.xlsx`);
}

export async function parseXlsxFile(file: File): Promise<{
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  // Match tab names case-insensitively; ignore extra tabs like "Change Oil" or "Battery"
  const findSheet = (targetName: string): XLSX.WorkSheet | undefined => {
    const exact = wb.SheetNames.find((n) => n.trim().toLowerCase() === targetName.toLowerCase());
    if (exact) return wb.Sheets[exact];
    return undefined;
  };

  const wsStocks = findSheet('Stocks');
  const wsIn = findSheet('Stock IN');
  const wsOut = findSheet('Stock OUT');

  if (!wsStocks && !wsIn && !wsOut) {
    throw new Error('Excel file must contain a "Stocks", "Stock IN", or "Stock OUT" sheet.');
  }

  const rawStocks = wsStocks ? XLSX.utils.sheet_to_json(wsStocks, { defval: '' }) : [];
  const rawIn = wsIn ? XLSX.utils.sheet_to_json(wsIn, { defval: '' }) : [];
  const rawOut = wsOut ? XLSX.utils.sheet_to_json(wsOut, { defval: '' }) : [];

  return {
    stocks: parseStocksRows(rawStocks),
    stockIn: parseTransactionRows(rawIn, 'IN'),
    stockOut: parseTransactionRows(rawOut, 'OUT'),
  };
}

function escapeCsv(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportProductsCsv(stocks: StockItem[]) {
  const headers = [
    'PartID',
    'Category',
    'Parts',
    'Serial',
    'Unit',
    'Current Stocks',
    'Total Stock IN',
    'Total Stock OUT',
    'Minimum Stock Alert',
    'Barcode',
  ];
  const lines = [headers.join(',')];
  for (const s of stocks) {
    lines.push(
      [
        s.partId,
        s.category,
        s.parts,
        s.serial,
        s.unit,
        s.currentStocks,
        s.totalStockIn,
        s.totalStockOut,
        s.minStockAlert,
        s.barcode,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `abliner-products-${dateStamp()}.csv`);
}

export function exportHistoryCsv(transactions: StockTransaction[]) {
  const headers = ['Date', 'Type', 'PartID', 'Category', 'Parts', 'Serial', 'Quantity', 'Unit', 'Notes'];
  const lines = [headers.join(',')];
  for (const t of transactions) {
    lines.push(
      [
        t.date,
        t.type === 'IN' ? 'STOCK IN' : 'STOCK OUT',
        t.partId,
        t.category,
        t.parts,
        t.serial,
        t.quantity,
        t.unit,
        t.notes,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `abliner-stock-history-${dateStamp()}.csv`);
}
