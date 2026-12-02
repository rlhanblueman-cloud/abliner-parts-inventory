import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  History,
  LayoutDashboard,
  Package,
  ScanBarcode,
  Settings,
  XCircle,
} from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { HistoryView } from './components/HistoryView';
import { ProductsView } from './components/ProductsView';
import { ScannerView } from './components/ScannerView';
import { SettingsView } from './components/SettingsView';
import { StockTransactionView } from './components/StockTransactionView';
import {
  DEFAULT_SETTINGS,
  deleteStock,
  getAllStockIn,
  getAllStockOut,
  getAllStocks,
  getSettings,
  getSyncQueue,
  markAllSynced,
  recordStockIn,
  recordStockOut,
  replaceAllInventoryData,
  saveSettings,
  upsertStock,
} from './db/inventoryDb';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import { AppSettings, StockItem, StockTransaction, TabId } from './types/inventory';
import { pullFromGoogleSheets, pushToGoogleSheets } from './utils/googleSheetsSync';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', mobileLabel: 'Dash', icon: LayoutDashboard },
  { id: 'products', label: 'Products', mobileLabel: 'Parts', icon: Package },
  { id: 'stockIn', label: 'Stock In', mobileLabel: 'In', icon: ArrowDownLeft },
  { id: 'stockOut', label: 'Stock Out', mobileLabel: 'Out', icon: ArrowUpRight },
  { id: 'scanner', label: 'Scanner', mobileLabel: 'Scan', icon: ScanBarcode },
  { id: 'history', label: 'History', mobileLabel: 'Log', icon: History },
  { id: 'settings', label: 'Settings', mobileLabel: 'Setup', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [stocks, setStocks] = useState<StockItem[]>([]);
  const [stockIn, setStockIn] = useState<StockTransaction[]>([]);
  const [stockOut, setStockOut] = useState<StockTransaction[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Cross-view routing state
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [preselectedPartId, setPreselectedPartId] = useState<string | null>(null);
  const [prefillBarcodeCode, setPrefillBarcodeCode] = useState<string | null>(null);
  const [initialViewProduct, setInitialViewProduct] = useState<StockItem | null>(null);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4000);
  }, []);

  const loadFromDb = useCallback(async () => {
    const [loadedStocks, loadedIn, loadedOut, loadedQueue, loadedSettings] =
      await Promise.all([
        getAllStocks(),
        getAllStockIn(),
        getAllStockOut(),
        getSyncQueue(),
        getSettings(),
      ]);
    setStocks(loadedStocks);
    setStockIn(loadedIn);
    setStockOut(loadedOut);
    setPendingCount(loadedQueue.length);
    setSettings(loadedSettings);
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    loadFromDb().catch((err) => {
      console.error(err);
      setIsLoaded(true);
      notify('error', 'Failed to initialize local IndexedDB storage.');
    });
  }, [loadFromDb, notify]);

  const handlePushToSheets = useCallback(
    async (urlOverride?: string, silent = false) => {
      const targetUrl = (urlOverride ?? settings.gasWebAppUrl).trim();
      if (!targetUrl) {
        if (!silent) {
          notify('error', 'Configure your Google Apps Script Web App URL in Settings first.');
        }
        return;
      }
      if (!navigator.onLine) {
        if (!silent) {
          notify('error', 'You are currently offline. Changes are saved locally.');
        }
        return;
      }

      setIsSyncing(true);
      try {
        const [latestStocks, latestIn, latestOut] = await Promise.all([
          getAllStocks(),
          getAllStockIn(),
          getAllStockOut(),
        ]);
        await pushToGoogleSheets(targetUrl, {
          stocks: latestStocks,
          stockIn: latestIn,
          stockOut: latestOut,
        });
        await markAllSynced();
        await loadFromDb();
        if (!silent) {
          notify('success', 'Synced local inventory to Google Sheets.');
        }
      } catch (err) {
        if (!silent) {
          notify('error', err instanceof Error ? err.message : 'Google Sheets sync failed.');
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [settings.gasWebAppUrl, loadFromDb, notify]
  );

  const handlePullFromSheets = useCallback(
    async (urlOverride?: string) => {
      const targetUrl = (urlOverride ?? settings.gasWebAppUrl).trim();
      if (!targetUrl) {
        notify('error', 'Configure your Google Apps Script Web App URL in Settings first.');
        return;
      }
      if (!navigator.onLine) {
        notify('error', 'Cannot pull from Google Sheets while offline.');
        return;
      }

      setIsSyncing(true);
      try {
        const pulled = await pullFromGoogleSheets(targetUrl);
        await replaceAllInventoryData({
          stocks: pulled.stocks,
          stockIn: pulled.stockIn,
          stockOut: pulled.stockOut,
          markSynced: true,
        });
        await saveSettings({ lastSyncedAt: new Date().toISOString() });
        await loadFromDb();
        notify(
          'success',
          `Pulled ${pulled.stocks.length} parts, ${pulled.stockIn.length} IN, ${pulled.stockOut.length} OUT from Google Sheets.`
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to pull from Google Sheets.');
      } finally {
        setIsSyncing(false);
      }
    },
    [settings.gasWebAppUrl, loadFromDb, notify]
  );

  // Auto-sync pending queue when returning online
  useEffect(() => {
    if (isLoaded && isOnline && settings.autoSync && settings.gasWebAppUrl && pendingCount > 0 && !isSyncing) {
      handlePushToSheets(settings.gasWebAppUrl, true);
    }
  }, [isLoaded, isOnline, settings.autoSync, settings.gasWebAppUrl, pendingCount, isSyncing, handlePushToSheets]);

  const maybeAutoSync = useCallback(async () => {
    if (navigator.onLine && settings.autoSync && settings.gasWebAppUrl) {
      await handlePushToSheets(settings.gasWebAppUrl, true);
    }
  }, [settings.autoSync, settings.gasWebAppUrl, handlePushToSheets]);

  const handleSaveSettings = async (partial: Partial<AppSettings>) => {
    const updated = await saveSettings(partial);
    setSettings(updated);
  };

  const handleSaveProduct = async (
    data: {
      partId: string;
      category: string;
      parts: string;
      serial: string;
      unit: string;
      currentStocks: number;
      totalStockIn?: number;
      totalStockOut?: number;
      minStockAlert: number;
      barcode: string;
    },
    isEdit: boolean,
    _newCategory?: string
  ) => {
    await upsertStock(data, isEdit);
    await loadFromDb();
    notify('success', isEdit ? `Updated ${data.parts}.` : `Added ${data.parts} (${data.partId}).`);
    await maybeAutoSync();
  };

  const handleDeleteProduct = async (partId: string) => {
    await deleteStock(partId);
    await loadFromDb();
    notify('success', `Deleted part ${partId}.`);
    await maybeAutoSync();
  };

  const handleStockInSubmit = async (params: {
    partId: string;
    quantity: number;
    date: string;
    notes: string;
  }) => {
    const res = await recordStockIn(params);
    await loadFromDb();
    notify('success', `Stock IN: +${res.transaction.quantity} ${res.stock.unit} (${res.stock.parts})`);
    await maybeAutoSync();
  };

  const handleStockOutSubmit = async (params: {
    partId: string;
    quantity: number;
    date: string;
    notes: string;
  }) => {
    const res = await recordStockOut(params);
    await loadFromDb();
    notify('success', `Stock OUT: -${res.transaction.quantity} ${res.stock.unit} (${res.stock.parts})`);
    await maybeAutoSync();
  };

  const handleImportReplaceData = async (data: {
    stocks: StockItem[];
    stockIn: StockTransaction[];
    stockOut: StockTransaction[];
  }) => {
    await replaceAllInventoryData({
      stocks: data.stocks,
      stockIn: data.stockIn,
      stockOut: data.stockOut,
      markSynced: false,
    });
    await loadFromDb();
    await maybeAutoSync();
  };

  const goStockIn = useCallback((partId?: string) => {
    if (partId) setPreselectedPartId(partId);
    setActiveTab('stockIn');
  }, []);

  const goStockOut = useCallback((partId?: string) => {
    if (partId) setPreselectedPartId(partId);
    setActiveTab('stockOut');
  }, []);

  return (
    <div className="min-h-screen bg-[#121212] text-[#F4F4F5] flex flex-col">
      {/* Compact Top App Bar */}
      <header className="sticky top-0 z-30 h-12 sm:h-14 bg-[#121212]/95 backdrop-blur-md border-b border-[#2E2E2E] pt-safe">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="font-display text-sm sm:text-base font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 text-left"
          >
            ABLINER PARTS INVENTORY
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-5 text-sm font-medium">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'products') setLowStockOnly(false);
                    setActiveTab(item.id);
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    active
                      ? 'border-[#3B82F6] text-white font-semibold'
                      : 'border-transparent text-zinc-400 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Contextual Action */}
          <div className="flex items-center gap-2 shrink-0">
            {!isInstalled && isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="min-h-[36px] px-3 rounded-lg bg-[#3B82F6] hover:bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Install App
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('scanner')}
                className="min-h-[36px] px-3 rounded-lg bg-[#1E1E1E] hover:bg-[#262626] border border-[#2E2E2E] text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <ScanBarcode className="w-3.5 h-3.5 text-[#3B82F6]" />
                Scan
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-14 sm:top-16 right-4 left-4 sm:left-auto sm:max-w-sm z-50">
          <div
            className={`rounded-xl px-4 py-3 shadow-xl border text-sm font-medium flex items-center gap-2.5 ${
              toast.type === 'success'
                ? 'bg-[#1E1E1E] border-[#22C55E]/60 text-[#22C55E]'
                : 'bg-[#1E1E1E] border-[#EF4444]/60 text-[#EF4444]'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="text-zinc-100">{toast.text}</span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-10">
        {!isLoaded ? (
          <div className="py-20 text-center text-sm text-zinc-400">
            Loading local IndexedDB warehouse database...
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                stocks={stocks}
                isOnline={isOnline}
                lastSyncedAt={settings.lastSyncedAt}
                pendingCount={pendingCount}
                isSyncing={isSyncing}
                hasGasUrl={Boolean(settings.gasWebAppUrl)}
                onSyncWithGoogleSheets={() => handlePushToSheets()}
                onNavigate={(tab) => {
                  if (tab === 'products') setLowStockOnly(false);
                  setActiveTab(tab);
                }}
                onOpenLowStock={() => {
                  setLowStockOnly(true);
                  setActiveTab('products');
                }}
                onQuickStockIn={goStockIn}
                onQuickStockOut={goStockOut}
              />
            )}

            {activeTab === 'products' && (
              <ProductsView
                stocks={stocks}
                categories={settings.customCategories}
                lowStockFilterOnly={lowStockOnly}
                onToggleLowStockFilter={setLowStockOnly}
                prefillBarcodeCode={prefillBarcodeCode}
                onClearPrefillBarcode={() => setPrefillBarcodeCode(null)}
                initialViewProduct={initialViewProduct}
                onClearInitialViewProduct={() => setInitialViewProduct(null)}
                onSaveProduct={handleSaveProduct}
                onDeleteProduct={handleDeleteProduct}
                onQuickStockIn={goStockIn}
                onQuickStockOut={goStockOut}
              />
            )}

            {activeTab === 'stockIn' && (
              <StockTransactionView
                mode="IN"
                stocks={stocks}
                preselectedPartId={preselectedPartId}
                onClearPreselectedPart={() => setPreselectedPartId(null)}
                onSubmitTransaction={handleStockInSubmit}
              />
            )}

            {activeTab === 'stockOut' && (
              <StockTransactionView
                mode="OUT"
                stocks={stocks}
                preselectedPartId={preselectedPartId}
                onClearPreselectedPart={() => setPreselectedPartId(null)}
                onSubmitTransaction={handleStockOutSubmit}
              />
            )}

            {activeTab === 'scanner' && (
              <ScannerView
                stocks={stocks}
                onGoStockIn={goStockIn}
                onGoStockOut={goStockOut}
                onQuickStockIn={handleStockInSubmit}
                onQuickStockOut={handleStockOutSubmit}
                onViewProduct={(item) => {
                  setInitialViewProduct(item);
                  setLowStockOnly(false);
                  setActiveTab('products');
                }}
                onAddNewWithCode={(code) => {
                  setPrefillBarcodeCode(code);
                  setLowStockOnly(false);
                  setActiveTab('products');
                }}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView stockIn={stockIn} stockOut={stockOut} />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                stocks={stocks}
                stockIn={stockIn}
                stockOut={stockOut}
                isOnline={isOnline}
                isSyncing={isSyncing}
                onSaveSettings={handleSaveSettings}
                onPullFromSheets={handlePullFromSheets}
                onPushToSheets={handlePushToSheets}
                onImportReplaceData={handleImportReplaceData}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (7 Tabs, Thumb Zone) */}
      <nav
        aria-label="Primary Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#18181B]/95 backdrop-blur-md border-t border-[#2E2E2E] pb-safe"
      >
        <div className="grid grid-cols-7 h-16 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const accentColor =
              item.id === 'stockIn' && active
                ? 'text-[#22C55E]'
                : item.id === 'stockOut' && active
                ? 'text-[#EF4444]'
                : active
                ? 'text-[#3B82F6]'
                : 'text-zinc-400 hover:text-zinc-200';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'products') setLowStockOnly(false);
                  setActiveTab(item.id);
                }}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${accentColor}`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
