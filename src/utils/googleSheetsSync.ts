import { DEFAULT_CATEGORIES, StockItem, StockTransaction } from '../types/inventory';
import {
  generateNextFallbackSerial,
  generateNextPartId,
  normalizeDateToMMDDYYYY,
  roundQty,
} from './formatters';

/**
 * Strips AppSheet's legacy column A "ID" or "_RowNumber" if present and normalizes keys.
 */
function normalizeRowKeys(row: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(row)) {
    const cleanKey = rawKey.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (cleanKey === 'id' || cleanKey === 'rownumber' || cleanKey === 'appsheetid') {
      continue;
    }
    normalized[cleanKey] = value;
  }
  return normalized;
}

function getField(row: Record<string, unknown>, ...candidates: string[]): string {
  for (const key of candidates) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function getNumField(row: Record<string, unknown>, fallback: number, ...candidates: string[]): number {
  for (const key of candidates) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      const parsed = Number(String(val).replace(/,/g, ''));
      if (Number.isFinite(parsed)) {
        return roundQty(parsed);
      }
    }
  }
  return fallback;
}

/**
 * Converts raw row arrays (2D spreadsheet matrix) OR object arrays into normalized StockItem[].
 * Automatically skips AppSheet column A "ID" if present.
 */
export function parseStocksRows(rows: unknown[]): StockItem[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  let objects: Record<string, unknown>[] = [];

  if (Array.isArray(rows[0])) {
    const matrix = rows as unknown[][];
    const headers = (matrix[0] || []).map((h) => String(h ?? '').trim());
    objects = matrix.slice(1).map((cells) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((header, idx) => {
        if (header) obj[header] = cells[idx];
      });
      return obj;
    });
  } else {
    objects = rows.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'));
  }

  const result: StockItem[] = [];
  const usedPartIds = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const rawRow of objects) {
    const row = normalizeRowKeys(rawRow);
    const parts = getField(row, 'parts', 'partname', 'productname', 'item', 'description', 'name');
    const partIdCol = getField(row, 'partid');
    const skuIdCol = getField(row, 'skuid', 'sku', 'itemcode', 'productid', 'code');
    const serialCol = getField(row, 'serial', 'serialno', 'serialnumber', 'partno');
    const barcodeCol = getField(row, 'barcode', 'barcodeno', 'ean', 'upc');

    if (!parts && !partIdCol && !skuIdCol && !serialCol && !barcodeCol) continue;

    // Prefer SKU-xxxx if SKU ID and PartID both exist (e.g. PartID has PartID-001)
    let partIdRaw = partIdCol || skuIdCol;
    let fallbackSerialFromPartId = '';
    if (skuIdCol && /^sku-/i.test(skuIdCol) && (!partIdCol || /^partid-/i.test(partIdCol))) {
      partIdRaw = skuIdCol;
      if (partIdCol && /^partid-/i.test(partIdCol)) {
        fallbackSerialFromPartId = partIdCol;
      }
    }

    let partId = partIdRaw;
    if (!partId || usedPartIds.has(partId.toLowerCase())) {
      partId = generateNextPartId(result);
    }
    usedPartIds.add(partId.toLowerCase());

    const serial = serialCol || fallbackSerialFromPartId || generateNextFallbackSerial(result);

    result.push({
      partId,
      category: getField(row, 'category', 'cat', 'group') || DEFAULT_CATEGORIES[0],
      parts: parts || partId,
      serial,
      unit: getField(row, 'unit', 'uom') || 'pcs',
      currentStocks: Math.max(0, getNumField(row, 0, 'currentstocks', 'currentstock', 'stocks', 'stock', 'qty', 'quantity')),
      totalStockIn: Math.max(0, getNumField(row, 0, 'totalstockin', 'stockin', 'totalin', 'in')),
      totalStockOut: Math.max(0, getNumField(row, 0, 'totalstockout', 'stockout', 'totalout', 'out')),
      minStockAlert: Math.max(0, getNumField(row, 5, 'minimumstockalert', 'minstockalert', 'minstock', 'minimum', 'reorderlevel')),
      barcode: barcodeCol,
      updatedAt: getField(row, 'updatedat') || nowIso,
      syncStatus: 'synced',
    });
  }

  return result;
}

export function parseTransactionRows(rows: unknown[], type: 'IN' | 'OUT'): StockTransaction[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  let objects: Record<string, unknown>[] = [];

  if (Array.isArray(rows[0])) {
    const matrix = rows as unknown[][];
    const headers = (matrix[0] || []).map((h) => String(h ?? '').trim());
    objects = matrix.slice(1).map((cells) => {
      const obj: Record<string, unknown> = {};
      headers.forEach((header, idx) => {
        if (header) obj[header] = cells[idx];
      });
      return obj;
    });
  } else {
    objects = rows.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'));
  }

  const result: StockTransaction[] = [];
  const nowIso = new Date().toISOString();

  objects.forEach((rawRow, index) => {
    const row = normalizeRowKeys(rawRow);
    const parts = getField(row, 'parts', 'partname', 'productname', 'item');
    const partId = getField(row, 'partid', 'sku', 'skuid');
    const qty = getNumField(row, 0, 'quantity', 'qty', 'amount');
    if ((!parts && !partId) || qty <= 0) return;

    const rawDate = row['date'] ?? row['txdate'] ?? row['transactiondate'];
    result.push({
      id: `${type}-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      partId,
      category: getField(row, 'category', 'cat'),
      parts: parts || partId,
      serial: getField(row, 'serial', 'serialno', 'serialnumber'),
      unit: getField(row, 'unit', 'uom') || 'pcs',
      quantity: qty,
      date: normalizeDateToMMDDYYYY(rawDate),
      notes: getField(row, 'notes', 'note', 'remarks', 'busno', 'busunit', 'supplier'),
      createdAt: getField(row, 'createdat') || nowIso,
      syncStatus: 'synced',
    });
  });

  return result;
}

export interface PullSyncResult {
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
}

function validateGasUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error('Please configure your Google Apps Script Web App URL in Settings first.');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Invalid URL protocol.');
    }
    return trimmed;
  } catch {
    throw new Error('Invalid Google Apps Script Web App URL format.');
  }
}

export async function pullFromGoogleSheets(gasUrl: string): Promise<PullSyncResult> {
  const validUrl = validateGasUrl(gasUrl);
  const separator = validUrl.includes('?') ? '&' : '?';
  const target = `${validUrl}${separator}action=pull&t=${Date.now()}`;

  const response = await fetch(target, {
    method: 'GET',
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(`Google Sheets server responded with status ${response.status}`);
  }

  const json = await response.json();
  if (json && json.status === 'error') {
    throw new Error(json.message || 'Apps Script returned an error during pull.');
  }

  const rawStocks = json.stocks ?? json.Stocks ?? json.data?.stocks ?? [];
  const rawStockIn = json.stockIn ?? json['Stock IN'] ?? json.stock_in ?? json.data?.stockIn ?? [];
  const rawStockOut = json.stockOut ?? json['Stock OUT'] ?? json.stock_out ?? json.data?.stockOut ?? [];

  return {
    stocks: parseStocksRows(rawStocks),
    stockIn: parseTransactionRows(rawStockIn, 'IN'),
    stockOut: parseTransactionRows(rawStockOut, 'OUT'),
  };
}

export async function pushToGoogleSheets(
  gasUrl: string,
  payload: {
    stocks: StockItem[];
    stockIn: StockTransaction[];
    stockOut: StockTransaction[];
  }
): Promise<{ status: string; message?: string }> {
  const validUrl = validateGasUrl(gasUrl);

  const body = JSON.stringify({
    action: 'sync',
    stocks: payload.stocks.map((s) => ({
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
    })),
    stockIn: payload.stockIn.map((t) => ({
      PartID: t.partId,
      Category: t.category,
      Parts: t.parts,
      Serial: t.serial,
      Unit: t.unit,
      Quantity: t.quantity,
      Date: t.date,
      Notes: t.notes,
    })),
    stockOut: payload.stockOut.map((t) => ({
      PartID: t.partId,
      Category: t.category,
      Parts: t.parts,
      Serial: t.serial,
      Unit: t.unit,
      Quantity: t.quantity,
      Date: t.date,
      Notes: t.notes,
    })),
  });

  // text/plain avoids CORS preflight OPTIONS requests in Google Apps Script
  const response = await fetch(validUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body,
  });

  if (!response.ok) {
    throw new Error(`Google Sheets push failed with status ${response.status}`);
  }

  const text = await response.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed.status === 'error') {
      throw new Error(parsed.message || 'Apps Script sync error');
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Apps Script')) {
      throw err;
    }
    return { status: 'ok', message: 'Synced to Google Sheets' };
  }
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `// ABLINER PARTS INVENTORY - Google Apps Script Web App
// 1. Open your Google Sheet with tabs: "Stocks", "Stock IN", "Stock OUT"
// 2. Go to Extensions -> Apps Script -> Paste this code -> Save
// 3. Click Deploy -> New deployment -> Web app
//    - Execute as: Me
//    - Who has access: Anyone
// 4. Copy the Web App URL and paste it in ABLINER Settings.

function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var result = {
    status: "ok",
    stocks: readTab_(ss, "Stocks"),
    stockIn: readTab_(ss, "Stock IN"),
    stockOut: readTab_(ss, "Stock OUT")
  };
  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (payload.action === "sync") {
      writeTab_(ss, "Stocks", [
        "PartID", "Category", "Parts", "Serial", "Unit",
        "Current Stocks", "Total Stock IN", "Total Stock OUT",
        "Minimum Stock Alert", "Barcode"
      ], payload.stocks || []);

      writeTab_(ss, "Stock IN", [
        "PartID", "Category", "Parts", "Serial", "Unit",
        "Quantity", "Date", "Notes"
      ], payload.stockIn || []);

      writeTab_(ss, "Stock OUT", [
        "PartID", "Category", "Parts", "Serial", "Unit",
        "Quantity", "Date", "Notes"
      ], payload.stockOut || []);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ status: "ok", syncedAt: new Date().toISOString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: "error", message: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function readTab_(ss, tabName) {
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0];
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var rowObj = {};
    var hasValue = false;
    for (var c = 0; c < headers.length; c++) {
      var key = String(headers[c] || "").trim();
      if (!key || key.toLowerCase() === "id" || key === "_RowNumber") continue;
      var val = values[r][c];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, ss.getSpreadsheetTimeZone(), "MM/dd/yyyy");
      }
      if (val !== "" && val !== null && val !== undefined) hasValue = true;
      rowObj[key] = val;
    }
    if (hasValue) rows.push(rowObj);
  }
  return rows;
}

function writeTab_(ss, tabName, headers, records) {
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) sheet = ss.insertSheet(tabName);
  sheet.clearContents();
  var matrix = [headers];
  for (var i = 0; i < records.length; i++) {
    var rec = records[i];
    var row = [];
    for (var h = 0; h < headers.length; h++) {
      var val = rec[headers[h]];
      row.push(val === undefined || val === null ? "" : val);
    }
    matrix.push(row);
  }
  sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
}
`;
