import React, { useMemo, useState } from 'react';
import { Calendar, History as HistoryIcon, Search, X } from 'lucide-react';
import { StockTransaction } from '../types/inventory';
import {
  formatQty,
  isoInputToMMDDYYYY,
  mmddyyyyToIsoInput,
  parseDateTimestamp,
} from '../utils/formatters';

interface HistoryViewProps {
  stockIn: StockTransaction[];
  stockOut: StockTransaction[];
}

export const HistoryView: React.FC<HistoryViewProps> = ({ stockIn, stockOut }) => {
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'IN' | 'OUT'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const combinedTransactions = useMemo(() => {
    const all = [...stockIn, ...stockOut];
    return all.sort((a, b) => {
      const dateDiff =
        parseDateTimestamp(b.date, b.createdAt) - parseDateTimestamp(a.date, a.createdAt);
      if (dateDiff !== 0) return dateDiff;
      return Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '');
    });
  }, [stockIn, stockOut]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const dFilter = dateFilter.trim();

    return combinedTransactions.filter((t) => {
      if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
      if (dFilter && t.date !== dFilter) return false;
      if (!q) return true;
      return (
        t.parts.toLowerCase().includes(q) ||
        t.partId.toLowerCase().includes(q) ||
        t.serial.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.notes && t.notes.toLowerCase().includes(q))
      );
    });
  }, [combinedTransactions, typeFilter, searchTerm, dateFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Stock History
          </h2>
          <p className="text-sm text-zinc-400 mt-0.5">
            {filtered.length} of {combinedTransactions.length} transactions
          </p>
        </div>

        {/* Segmented Type Filter */}
        <div className="inline-flex p-1 rounded-xl bg-[#1E1E1E] border border-[#2E2E2E] self-start">
          <button
            type="button"
            onClick={() => setTypeFilter('ALL')}
            className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              typeFilter === 'ALL'
                ? 'bg-[#3B82F6] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setTypeFilter('IN')}
            className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              typeFilter === 'IN'
                ? 'bg-[#22C55E] text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Stock IN
          </button>
          <button
            type="button"
            onClick={() => setTypeFilter('OUT')}
            className={`min-h-[40px] px-4 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              typeFilter === 'OUT'
                ? 'bg-[#EF4444] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Stock OUT
          </button>
        </div>
      </div>

      {/* Search & Date Filter */}
      <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-7 relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search Part, SKU, Serial, or Bus/Unit Note..."
            className="w-full min-h-[46px] pl-10 pr-9 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white placeholder:text-zinc-500 text-sm focus:outline-none focus:border-[#3B82F6]"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="sm:col-span-5 flex gap-2">
          <div className="relative flex-1">
            <Calendar className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="date"
              value={mmddyyyyToIsoInput(dateFilter)}
              onChange={(e) =>
                setDateFilter(e.target.value ? isoInputToMMDDYYYY(e.target.value) : '')
              }
              className="w-full min-h-[46px] pl-10 pr-3 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6] [color-scheme:dark]"
            />
          </div>
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="min-h-[46px] px-3 rounded-xl bg-[#262626] hover:bg-[#303030] text-xs font-semibold text-zinc-300 shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Transaction List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-8 text-center space-y-2">
          <HistoryIcon className="w-10 h-10 text-zinc-500 mx-auto" />
          <h3 className="font-display text-lg font-bold text-white">No Transactions Found</h3>
          <p className="text-sm text-zinc-400">
            {combinedTransactions.length === 0
              ? 'Stock IN and Stock OUT transactions will appear here.'
              : 'No records match your selected filters.'}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] divide-y divide-[#2E2E2E] overflow-hidden">
          {filtered.map((tx) => {
            const isIn = tx.type === 'IN';
            return (
              <div
                key={tx.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold tracking-wide ${
                        isIn
                          ? 'bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30'
                          : 'bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/30'
                      }`}
                    >
                      {isIn ? 'STOCK IN' : 'STOCK OUT'}
                    </span>
                    <span className="font-mono text-xs text-zinc-300">{tx.date}</span>
                    <span aria-hidden="true" className="text-zinc-600">
                      ·
                    </span>
                    <span className="font-mono text-xs text-[#3B82F6] font-semibold">
                      {tx.partId}
                    </span>
                    {tx.serial && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span className="font-mono text-xs text-zinc-400">{tx.serial}</span>
                      </>
                    )}
                  </div>

                  <div className="font-display font-bold text-white text-base break-words">
                    {tx.parts}
                  </div>

                  <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-x-2">
                    <span>{tx.category || 'Uncategorized'}</span>
                    {tx.notes && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-zinc-200 font-medium">Note: {tx.notes}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="sm:text-right shrink-0 flex sm:block items-baseline justify-between pt-2 sm:pt-0 border-t sm:border-t-0 border-[#2E2E2E]">
                  <span className="text-xs text-zinc-500 sm:hidden">Quantity</span>
                  <div
                    className={`font-mono tabular-nums text-xl font-bold ${
                      isIn ? 'text-[#22C55E]' : 'text-[#EF4444]'
                    }`}
                  >
                    {isIn ? '+' : '-'}
                    {formatQty(tx.quantity)}{' '}
                    <span className="text-xs font-normal text-zinc-400">{tx.unit}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
