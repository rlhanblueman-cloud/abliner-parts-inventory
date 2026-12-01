import React from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Package,
  RefreshCw,
  ScanBarcode,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { StockItem, TabId } from '../types/inventory';
import { formatLastSynced, formatQty, roundQty } from '../utils/formatters';

interface DashboardViewProps {
  stocks: StockItem[];
  isOnline: boolean;
  lastSyncedAt: string | null;
  pendingCount: number;
  isSyncing: boolean;
  hasGasUrl: boolean;
  onSyncWithGoogleSheets: () => void;
  onNavigate: (tab: TabId) => void;
  onOpenLowStock: () => void;
  onQuickStockIn: (partId?: string) => void;
  onQuickStockOut: (partId?: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  stocks,
  isOnline,
  lastSyncedAt,
  pendingCount,
  isSyncing,
  hasGasUrl,
  onSyncWithGoogleSheets,
  onNavigate,
  onOpenLowStock,
  onQuickStockIn,
  onQuickStockOut,
}) => {
  const totalProducts = stocks.length;
  const totalStockQty = roundQty(stocks.reduce((sum, s) => sum + (s.currentStocks || 0), 0));
  const totalStockIn = roundQty(stocks.reduce((sum, s) => sum + (s.totalStockIn || 0), 0));
  const totalStockOut = roundQty(stocks.reduce((sum, s) => sum + (s.totalStockOut || 0), 0));
  const lowStockItems = stocks.filter((s) => s.currentStocks <= s.minStockAlert);

  return (
    <div className="space-y-6">
      {/* Connectivity & Sync Status Banner */}
      <section className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
                isOnline
                  ? 'bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30'
                  : 'bg-[#F97316]/15 text-[#F97316] border border-[#F97316]/30'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? 'Online' : 'Offline Mode'}
            </span>
            <span className="text-xs text-zinc-400">
              Last Synced: <span className="text-zinc-200 font-medium">{formatLastSynced(lastSyncedAt)}</span>
            </span>
            {pendingCount > 0 && (
              <span className="text-xs text-[#F97316] font-medium font-mono tabular-nums">
                · {pendingCount} pending local {pendingCount === 1 ? 'change' : 'changes'}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            All stock updates save instantly to local IndexedDB and sync to Google Sheets when online.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!hasGasUrl) {
              onNavigate('settings');
            } else {
              onSyncWithGoogleSheets();
            }
          }}
          disabled={isSyncing || (!isOnline && hasGasUrl)}
          className="min-h-[52px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing
            ? 'Syncing Sheets...'
            : hasGasUrl
            ? 'Sync with Google Sheets'
            : 'Configure Google Sheets'}
        </button>
      </section>

      {/* Primary Stockman Thumb Actions */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onQuickStockIn()}
          className="min-h-[60px] px-5 rounded-2xl bg-[#22C55E] hover:bg-green-500 active:scale-[0.99] text-black font-display font-bold text-base inline-flex items-center justify-center gap-2.5 transition-all"
        >
          <ArrowDownLeft className="w-5 h-5 stroke-[2.5]" />
          Stock IN
        </button>
        <button
          type="button"
          onClick={() => onQuickStockOut()}
          className="min-h-[60px] px-5 rounded-2xl bg-[#EF4444] hover:bg-red-500 active:scale-[0.99] text-white font-display font-bold text-base inline-flex items-center justify-center gap-2.5 transition-all"
        >
          <ArrowUpRight className="w-5 h-5 stroke-[2.5]" />
          Stock OUT
        </button>
        <button
          type="button"
          onClick={() => onNavigate('scanner')}
          className="min-h-[60px] px-5 rounded-2xl bg-[#1E1E1E] hover:bg-[#262626] border border-[#2E2E2E] active:scale-[0.99] text-white font-display font-bold text-base inline-flex items-center justify-center gap-2.5 transition-all"
        >
          <ScanBarcode className="w-5 h-5 text-[#3B82F6]" />
          Scan Part
        </button>
      </section>

      {/* 5 Core Inventory KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="text-left rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] hover:border-[#3B82F6]/60 p-4 sm:p-5 transition-colors"
        >
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium">Total Products</span>
            <Package className="w-4 h-4 text-[#3B82F6]" />
          </div>
          <div className="font-mono tabular-nums text-3xl font-bold text-white mt-2">
            {totalProducts}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Unique SKU parts</div>
        </button>

        <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-4 sm:p-5">
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium">Total Stock Qty</span>
            <Boxes className="w-4 h-4 text-[#3B82F6]" />
          </div>
          <div className="font-mono tabular-nums text-3xl font-bold text-white mt-2">
            {formatQty(totalStockQty)}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Units on shelf</div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="text-left rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] hover:border-[#22C55E]/50 p-4 sm:p-5 transition-colors"
        >
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium">Total Stock In</span>
            <ArrowDownLeft className="w-4 h-4 text-[#22C55E]" />
          </div>
          <div className="font-mono tabular-nums text-3xl font-bold text-[#22C55E] mt-2">
            {formatQty(totalStockIn)}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Cumulative received</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="text-left rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] hover:border-[#EF4444]/50 p-4 sm:p-5 transition-colors"
        >
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium">Total Stock Out</span>
            <ArrowUpRight className="w-4 h-4 text-[#EF4444]" />
          </div>
          <div className="font-mono tabular-nums text-3xl font-bold text-[#EF4444] mt-2">
            {formatQty(totalStockOut)}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Cumulative released</div>
        </button>

        <button
          type="button"
          onClick={onOpenLowStock}
          className={`col-span-2 lg:col-span-1 text-left rounded-2xl border p-4 sm:p-5 transition-colors ${
            lowStockItems.length > 0
              ? 'bg-[#F97316]/10 border-[#F97316]/50 hover:bg-[#F97316]/15'
              : 'bg-[#1E1E1E] border-[#2E2E2E] hover:border-zinc-600'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-300">Low Stock Alerts</span>
            {lowStockItems.length > 0 ? (
              <AlertTriangle className="w-4 h-4 text-[#F97316]" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
            )}
          </div>
          <div
            className={`font-mono tabular-nums text-3xl font-bold mt-2 ${
              lowStockItems.length > 0 ? 'text-[#F97316]' : 'text-[#22C55E]'
            }`}
          >
            {lowStockItems.length}
          </div>
          <div className="text-xs text-zinc-400 mt-1">
            {lowStockItems.length > 0 ? 'Tap to view low stock parts' : 'All stock levels healthy'}
          </div>
        </button>
      </section>

      {/* Low Stock Watchlist */}
      <section className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#2E2E2E] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle
              className={`w-5 h-5 ${lowStockItems.length > 0 ? 'text-[#F97316]' : 'text-zinc-500'}`}
            />
            <h3 className="font-display text-base font-bold text-white">
              Low Stock Watchlist
            </h3>
          </div>
          {lowStockItems.length > 0 && (
            <button
              type="button"
              onClick={onOpenLowStock}
              className="min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[#3B82F6] hover:bg-[#3B82F6]/10 transition-colors whitespace-nowrap"
            >
              View All ({lowStockItems.length})
            </button>
          )}
        </div>

        {lowStockItems.length === 0 ? (
          <div className="p-6 text-center text-sm text-zinc-400">
            {stocks.length === 0
              ? 'No parts in inventory yet. Tap Products to add parts or pull from Google Sheets in Settings.'
              : 'Every part is currently above its Minimum Stock Alert level.'}
          </div>
        ) : (
          <div className="divide-y divide-[#2E2E2E]">
            {lowStockItems.slice(0, 6).map((item) => (
              <div
                key={item.partId}
                className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-medium text-white truncate">{item.parts}</div>
                  <div className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span className="font-mono text-zinc-300">{item.partId}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>Alert &le; {formatQty(item.minStockAlert)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="text-right">
                    <div className="font-mono tabular-nums text-base font-bold text-[#F97316]">
                      {formatQty(item.currentStocks)}{' '}
                      <span className="text-xs font-normal text-zinc-400">{item.unit}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onQuickStockIn(item.partId)}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/30 text-[#22C55E] text-xs font-bold whitespace-nowrap transition-colors"
                  >
                    + Stock In
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
