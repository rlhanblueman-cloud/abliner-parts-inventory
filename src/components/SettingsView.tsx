import React, { useRef, useState } from 'react';
import {
  Check,
  CloudDownload,
  CloudUpload,
  Code2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Save,
  Smartphone,
  Upload,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppSettings, StockItem, StockTransaction } from '../types/inventory';
import {
  exportDatabaseToJson,
  exportDatabaseToXlsx,
  exportHistoryCsv,
  exportProductsCsv,
  parseJsonBackupFile,
  parseXlsxFile,
} from '../utils/exportImport';
import { formatLastSynced } from '../utils/formatters';
import { GOOGLE_APPS_SCRIPT_TEMPLATE } from '../utils/googleSheetsSync';

interface SettingsViewProps {
  settings: AppSettings;
  stocks: StockItem[];
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
  isOnline: boolean;
  isSyncing: boolean;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onPullFromSheets: (url: string) => Promise<void>;
  onPushToSheets: (url: string) => Promise<void>;
  onImportReplaceData: (data: {
    stocks: StockItem[];
    stockIn: StockTransaction[];
    stockOut: StockTransaction[];
  }) => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  stocks,
  stockIn,
  stockOut,
  isOnline,
  isSyncing,
  onSaveSettings,
  onPullFromSheets,
  onPushToSheets,
  onImportReplaceData,
  onNotify,
}) => {
  const [urlInput, setUrlInput] = useState(settings.gasWebAppUrl || '');
  const [showScript, setShowScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const xlsxInputRef = useRef<HTMLInputElement | null>(null);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const handleSaveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings({ gasWebAppUrl: urlInput.trim() });
    onNotify('success', 'Google Apps Script Web App URL saved locally.');
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      onNotify('error', 'Clipboard unavailable. Please copy the script manually.');
    }
  };

  const handleJsonSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseJsonBackupFile(file);
      setPendingConfirm({
        title: 'Restore JSON Backup?',
        message: `This will replace your current local inventory with ${parsed.stocks.length} parts, ${parsed.stockIn.length} Stock IN logs, and ${parsed.stockOut.length} Stock OUT logs from "${file.name}".`,
        confirmLabel: 'Replace Local Data',
        onConfirm: async () => {
          await onImportReplaceData(parsed);
          onNotify('success', 'JSON backup imported into IndexedDB.');
        },
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to parse JSON file.');
    }
  };

  const handleXlsxSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseXlsxFile(file);
      setPendingConfirm({
        title: 'Import Excel (.xlsx) Data?',
        message: `Found ${parsed.stocks.length} parts in "Stocks", ${parsed.stockIn.length} rows in "Stock IN", and ${parsed.stockOut.length} rows in "Stock OUT". Importing will replace existing local data.`,
        confirmLabel: 'Import & Replace',
        onConfirm: async () => {
          await onImportReplaceData(parsed);
          onNotify('success', 'Excel workbook imported into IndexedDB.');
        },
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to parse Excel file.');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div>
        <h2 className="font-display text-2xl font-bold text-white tracking-tight">
          Settings &amp; Data Sync
        </h2>
        <p className="text-sm text-zinc-400 mt-0.5">
          Configure Google Sheets sync, offline backups, and Android PWA installation.
        </p>
      </div>

      {/* Section 1: Google Sheets Sync */}
      <section className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-5">
        <div>
          <h3 className="font-display text-lg font-bold text-white">
            Google Sheets Integration
          </h3>
          <p className="text-xs text-zinc-400 mt-1">
            Maps directly to 3 sheet tabs: <span className="text-zinc-200 font-mono">Stocks</span>,{' '}
            <span className="text-zinc-200 font-mono">Stock IN</span>, and{' '}
            <span className="text-zinc-200 font-mono">Stock OUT</span> (extra tabs like Change Oil or Battery and legacy AppSheet ID columns are ignored).
          </p>
        </div>

        <form onSubmit={handleSaveUrl} className="space-y-2.5">
          <label htmlFor="gas-url" className="block text-xs font-medium text-zinc-400">
            Google Apps Script Web App URL
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="gas-url"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="flex-1 min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white placeholder:text-zinc-500 text-sm font-mono focus:outline-none focus:border-[#3B82F6]"
            />
            <button
              type="submit"
              className="min-h-[48px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
            >
              <Save className="w-4 h-4" />
              Save URL
            </button>
          </div>
        </form>

        {/* Auto-Sync Toggle */}
        <div className="flex items-center justify-between gap-4 py-3 border-y border-[#2E2E2E]">
          <div>
            <div className="text-sm font-semibold text-white">Auto-Sync when Online</div>
            <div className="text-xs text-zinc-400">
              Automatically pushes changes to Google Sheets when connection is active.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoSync}
            onClick={() => onSaveSettings({ autoSync: !settings.autoSync })}
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              settings.autoSync ? 'bg-[#22C55E]' : 'bg-[#333333]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow transition-transform ${
                settings.autoSync ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Pull & Push Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={isSyncing || !isOnline}
            onClick={() => {
              const targetUrl = urlInput.trim() || settings.gasWebAppUrl;
              if (!targetUrl) {
                onNotify('error', 'Enter and save your Google Apps Script Web App URL first.');
                return;
              }
              setPendingConfirm({
                title: 'Pull from Google Sheets?',
                message:
                  'This will fetch rows from "Stocks", "Stock IN", and "Stock OUT" and replace your local IndexedDB data. Extra tabs and AppSheet column A IDs will be ignored.',
                confirmLabel: 'Pull & Import',
                onConfirm: async () => {
                  await onSaveSettings({ gasWebAppUrl: targetUrl });
                  await onPullFromSheets(targetUrl);
                },
              });
            }}
            className="min-h-[52px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] disabled:opacity-40 border border-[#2E2E2E] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <CloudDownload className="w-5 h-5 text-[#3B82F6]" />
            Pull from Google Sheets
          </button>

          <button
            type="button"
            disabled={isSyncing || !isOnline}
            onClick={async () => {
              const targetUrl = urlInput.trim() || settings.gasWebAppUrl;
              if (!targetUrl) {
                onNotify('error', 'Enter and save your Google Apps Script Web App URL first.');
                return;
              }
              await onSaveSettings({ gasWebAppUrl: targetUrl });
              await onPushToSheets(targetUrl);
            }}
            className="min-h-[52px] px-4 rounded-xl bg-[#3B82F6] hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <CloudUpload className="w-5 h-5" />
            Push to Google Sheets
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span>
            Last Synced: <span className="text-zinc-200">{formatLastSynced(settings.lastSyncedAt)}</span>
          </span>
          <button
            type="button"
            onClick={() => setShowScript((s) => !s)}
            className="text-[#3B82F6] hover:underline font-semibold inline-flex items-center gap-1.5 min-h-[36px]"
          >
            <Code2 className="w-4 h-4" />
            {showScript ? 'Hide Apps Script Code' : 'View Apps Script Setup Code'}
          </button>
        </div>

        {showScript && (
          <div className="rounded-xl bg-[#121212] border border-[#2E2E2E] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-300">
                Paste into Extensions &rarr; Apps Script &rarr; Deploy as Web App
              </span>
              <button
                type="button"
                onClick={handleCopyScript}
                className="min-h-[36px] px-3 rounded-lg bg-[#262626] hover:bg-[#303030] text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                {copiedScript ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedScript ? 'Copied' : 'Copy Code'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-zinc-300 overflow-x-auto max-h-64 leading-relaxed">
              {GOOGLE_APPS_SCRIPT_TEMPLATE}
            </pre>
          </div>
        )}
      </section>

      {/* Section 2: Local Offline Backup & Restore */}
      <section className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold text-white">
            Local Offline Backup &amp; Restore
          </h3>
          <p className="text-xs text-zinc-400 mt-1">
            Export or restore your entire database offline. Excel (.xlsx) files use 3 sheets: Stocks, Stock IN, and Stock OUT.
          </p>
        </div>

        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleJsonSelected}
          className="hidden"
        />
        <input
          ref={xlsxInputRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={handleXlsxSelected}
          className="hidden"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => exportDatabaseToXlsx({ stocks, stockIn, stockOut })}
            className="min-h-[50px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#22C55E]" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => xlsxInputRef.current?.click()}
            className="min-h-[50px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Upload className="w-4 h-4 text-[#3B82F6]" />
            Import Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => exportDatabaseToJson({ stocks, stockIn, stockOut, settings })}
            className="min-h-[50px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4 text-[#3B82F6]" />
            Export Full JSON
          </button>
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="min-h-[50px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Upload className="w-4 h-4 text-[#F97316]" />
            Restore from JSON
          </button>

          <button
            type="button"
            onClick={() => exportProductsCsv(stocks)}
            className="min-h-[50px] px-4 rounded-xl bg-[#121212] hover:bg-[#262626] border border-[#2E2E2E] text-zinc-200 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <FileText className="w-4 h-4 text-zinc-400" />
            Export Products CSV
          </button>
          <button
            type="button"
            onClick={() => exportHistoryCsv([...stockIn, ...stockOut])}
            className="min-h-[50px] px-4 rounded-xl bg-[#121212] hover:bg-[#262626] border border-[#2E2E2E] text-zinc-200 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <FileText className="w-4 h-4 text-zinc-400" />
            Export History CSV
          </button>
        </div>
      </section>

      {/* Section 3: Android PWA Installation */}
      <section className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B82F6]/15 border border-[#3B82F6]/30 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-[#3B82F6]" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-white">
                Install as Android App (PWA)
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {isInstalled
                  ? 'Running in installed standalone app mode.'
                  : 'Install ABLINER PARTS INVENTORY to your phone home screen for offline warehouse access.'}
              </p>
            </div>
          </div>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="min-h-[48px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
            >
              <Download className="w-4 h-4" />
              Install App Now
            </button>
          )}

          {!isInstalled && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="min-h-[48px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-white text-sm font-semibold shrink-0"
            >
              iPhone Install Guide
            </button>
          )}
        </div>

        <div className="rounded-xl bg-[#121212] border border-[#2E2E2E] p-4 space-y-2.5 text-sm text-zinc-300">
          <div className="font-semibold text-white">
            Step-by-Step Android Installation (Google Chrome):
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-zinc-300 leading-relaxed">
            <li>
              Open this app URL in <strong className="text-white">Google Chrome</strong> on your Android smartphone while online so all offline files and barcode libraries are cached.
            </li>
            <li>
              Tap the <strong className="text-white">Install App Now</strong> button above (if shown), or tap the <strong className="text-white">3-dot menu (&vellip;)</strong> in the top-right corner of Chrome.
            </li>
            <li>
              Select <strong className="text-white">Add to Home screen</strong> or <strong className="text-white">Install app</strong>.
            </li>
            <li>
              Tap <strong className="text-white">Install</strong> on the confirmation prompt.
            </li>
            <li>
              Open <strong className="text-white">ABLINER</strong> directly from your Android home screen — it now launches full-screen and works 100% offline inside the warehouse.
            </li>
          </ol>
        </div>
      </section>

      {/* Confirmation Modal */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">{pendingConfirm.title}</h3>
            <p className="text-sm text-zinc-300 leading-relaxed">{pendingConfirm.message}</p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="flex-1 min-h-[48px] rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 font-semibold text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  await action();
                }}
                className="flex-1 min-h-[48px] rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white font-bold text-sm"
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS Guide Modal */}
      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">Install on iPhone / iPad</h3>
            <p className="text-sm text-zinc-300 leading-relaxed">
              1. Tap the <strong className="text-white">Share</strong> button in Safari.
              <br />
              2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[48px] rounded-xl bg-[#3B82F6] text-white font-bold text-sm"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
