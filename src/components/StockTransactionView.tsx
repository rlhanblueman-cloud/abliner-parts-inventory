import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ScanBarcode,
  Search,
} from 'lucide-react';
import { StockItem } from '../types/inventory';
import {
  findProductByCode,
  formatQty,
  getTodayMMDDYYYY,
  isoInputToMMDDYYYY,
  mmddyyyyToIsoInput,
  roundQty,
} from '../utils/formatters';
import { getRecentBusUnits, saveRecentBusUnit } from '../utils/recentBusUnits';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface StockTransactionViewProps {
  mode: 'IN' | 'OUT';
  stocks: StockItem[];
  preselectedPartId?: string | null;
  onClearPreselectedPart?: () => void;
  onSubmitTransaction: (params: {
    partId: string;
    quantity: number;
    date: string;
    notes: string;
  }) => Promise<void>;
}

export const StockTransactionView: React.FC<StockTransactionViewProps> = ({
  mode,
  stocks,
  preselectedPartId,
  onClearPreselectedPart,
  onSubmitTransaction,
}) => {
  const isStockIn = mode === 'IN';
  const quickIncrements = isStockIn ? [1, 5, 10] : [0.5, 1, 2, 5];

  const notesInputRef = useRef<HTMLInputElement | null>(null);

  const [partSearch, setPartSearch] = useState('');
  const [selectedPartId, setSelectedPartId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [dateStr, setDateStr] = useState(getTodayMMDDYYYY());
  const [notes, setNotes] = useState('');
  const [recentUnits, setRecentUnits] = useState<string[]>(() => getRecentBusUnits());
  const [noteError, setNoteError] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (preselectedPartId) {
      setSelectedPartId(preselectedPartId);
      setErrorMsg('');
      setSuccessMsg('');
      setNoteError(false);
      onClearPreselectedPart?.();
    }
  }, [preselectedPartId, onClearPreselectedPart]);

  // Reset messages when switching between IN and OUT tabs
  useEffect(() => {
    setErrorMsg('');
    setSuccessMsg('');
    setQuantity('');
    setNotes('');
    setNoteError(false);
    setRecentUnits(getRecentBusUnits());
    setDateStr(getTodayMMDDYYYY());
  }, [mode]);

  const filteredParts = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    if (!q) return stocks;
    return stocks.filter(
      (s) =>
        s.parts.toLowerCase().includes(q) ||
        s.partId.toLowerCase().includes(q) ||
        s.serial.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.barcode && s.barcode.toLowerCase().includes(q))
    );
  }, [stocks, partSearch]);

  const selectedPart = useMemo(
    () => stocks.find((s) => s.partId === selectedPartId),
    [stocks, selectedPartId]
  );

  const numericQty = Number(quantity);
  const isNegativeStockError =
    !isStockIn &&
    selectedPart !== undefined &&
    Number.isFinite(numericQty) &&
    numericQty > selectedPart.currentStocks;

  const handleQuickAdd = (inc: number) => {
    const current = Number(quantity) || 0;
    const next = roundQty(current + inc);
    setQuantity(String(next));
    setErrorMsg('');
  };

  const handleScanDetected = (code: string) => {
    setShowScanner(false);
    const matched = findProductByCode(stocks, code);
    if (matched) {
      setSelectedPartId(matched.partId);
      setPartSearch('');
      setErrorMsg('');
    } else {
      setPartSearch(code);
      setErrorMsg(`No part found matching "${code}".`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!selectedPart) {
      setErrorMsg('Please select a part from the list or scan its barcode.');
      return;
    }

    const qty = roundQty(Number(quantity));
    if (!Number.isFinite(qty) || qty <= 0) {
      setErrorMsg('Please enter a valid quantity greater than 0.');
      return;
    }

    if (!isStockIn && qty > selectedPart.currentStocks) {
      setErrorMsg(
        `Insufficient stock! Available: ${formatQty(selectedPart.currentStocks)} ${selectedPart.unit}. Current Stocks cannot become negative.`
      );
      return;
    }

    const cleanedNotes = notes.trim();
    if (!isStockIn && !cleanedNotes) {
      setNoteError(true);
      setErrorMsg('Please enter or tap the Bus Unit / Note (e.g., Bus L2021) before confirming.');
      notesInputRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmitTransaction({
        partId: selectedPart.partId,
        quantity: qty,
        date: dateStr.trim() || getTodayMMDDYYYY(),
        notes: cleanedNotes,
      });
      if (!isStockIn && cleanedNotes) {
        setRecentUnits(saveRecentBusUnit(cleanedNotes));
      }
      setSuccessMsg(
        `${isStockIn ? 'Stock IN' : 'Stock OUT'} recorded: ${formatQty(qty)} ${selectedPart.unit} of ${selectedPart.parts}.`
      );
      setQuantity('');
      setNotes('');
      setNoteError(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
            {isStockIn ? (
              <ArrowDownLeft className="w-6 h-6 text-[#22C55E]" />
            ) : (
              <ArrowUpRight className="w-6 h-6 text-[#EF4444]" />
            )}
            {isStockIn ? 'Stock IN (Receive Parts)' : 'Stock OUT (Release Parts)'}
          </h2>
          <p className="text-sm text-zinc-400 mt-0.5">
            {isStockIn
              ? 'Add incoming deliveries or initial stock to inventory.'
              : 'Release parts for bus maintenance or repair units.'}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-[#EF4444]/15 border border-[#EF4444]/50 text-[#EF4444] text-sm font-medium flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-[#22C55E]/15 border border-[#22C55E]/50 text-[#22C55E] text-sm font-medium flex items-start gap-2.5">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-4 sm:p-6 space-y-5"
      >
        {/* Part Picker + Scan */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-zinc-400">
              1. Select or Scan Part *
            </label>
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#3B82F6]/15 hover:bg-[#3B82F6]/25 border border-[#3B82F6]/30 text-[#3B82F6] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <ScanBarcode className="w-4 h-4" />
              Scan Barcode / SKU
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={partSearch}
              onChange={(e) => setPartSearch(e.target.value)}
              placeholder="Filter dropdown by name, SKU, or serial..."
              className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white placeholder:text-zinc-500 text-sm focus:outline-none focus:border-[#3B82F6]"
            />
          </div>

          <select
            value={selectedPartId}
            onChange={(e) => {
              setSelectedPartId(e.target.value);
              setErrorMsg('');
              setSuccessMsg('');
            }}
            required
            className="w-full min-h-[52px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm font-medium focus:outline-none focus:border-[#3B82F6]"
          >
            <option value="">-- Choose Part ({filteredParts.length} available) --</option>
            {filteredParts.map((item) => (
              <option key={item.partId} value={item.partId}>
                {item.parts} [{item.partId} · {item.serial}] — {formatQty(item.currentStocks)}{' '}
                {item.unit}
              </option>
            ))}
          </select>

          {selectedPart && (
            <div className="p-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">{selectedPart.parts}</div>
                <div className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                  <span className="font-mono text-[#3B82F6]">{selectedPart.partId}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedPart.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{selectedPart.serial}</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] text-zinc-400">Available</div>
                <div className="font-mono tabular-nums text-lg font-bold text-white">
                  {formatQty(selectedPart.currentStocks)}{' '}
                  <span className="text-xs font-normal text-zinc-400">{selectedPart.unit}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Quantity + Quick Presets */}
        <div className="space-y-2.5">
          <label htmlFor="tx-quantity" className="block text-xs font-medium text-zinc-400">
            2. Quantity {isStockIn ? 'Received' : 'Released'} (decimals supported) *
          </label>
          <div className="flex items-center gap-3">
            <input
              id="tx-quantity"
              type="number"
              step="any"
              min="0.0001"
              inputMode="decimal"
              required
              value={quantity}
              onChange={(e) => {
                setQuantity(e.target.value);
                setErrorMsg('');
              }}
              placeholder="0"
              className={`flex-1 min-h-[56px] px-4 rounded-xl bg-[#121212] border font-mono tabular-nums text-2xl font-bold text-white focus:outline-none ${
                isNegativeStockError
                  ? 'border-[#EF4444] text-[#EF4444]'
                  : 'border-[#2E2E2E] focus:border-[#3B82F6]'
              }`}
            />
            {selectedPart && (
              <div className="min-h-[56px] px-4 rounded-xl bg-[#121212] border border-[#2E2E2E] flex items-center justify-center text-sm font-semibold text-zinc-300 shrink-0">
                {selectedPart.unit}
              </div>
            )}
          </div>

          {isNegativeStockError && selectedPart && (
            <p className="text-xs font-semibold text-[#EF4444]">
              Cannot release {quantity} {selectedPart.unit} — only{' '}
              {formatQty(selectedPart.currentStocks)} {selectedPart.unit} in stock.
            </p>
          )}

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
            {quickIncrements.map((inc) => (
              <button
                key={inc}
                type="button"
                onClick={() => handleQuickAdd(inc)}
                className="min-h-[48px] rounded-xl bg-[#262626] hover:bg-[#303030] active:scale-[0.98] border border-[#2E2E2E] font-mono tabular-nums text-sm font-bold text-white transition-all"
              >
                +{inc}
              </button>
            ))}
          </div>
        </div>

        {/* Date (MM/DD/YYYY) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="tx-date-text" className="block text-xs font-medium text-zinc-400 mb-1.5">
              3. Date (MM/DD/YYYY)
            </label>
            <input
              id="tx-date-text"
              type="text"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              placeholder="MM/DD/YYYY"
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white font-mono text-sm focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label htmlFor="tx-date-picker" className="block text-xs font-medium text-zinc-400 mb-1.5">
              Pick Calendar Date
            </label>
            <input
              id="tx-date-picker"
              type="date"
              value={mmddyyyyToIsoInput(dateStr)}
              onChange={(e) => {
                if (e.target.value) {
                  setDateStr(isoInputToMMDDYYYY(e.target.value));
                }
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6] [color-scheme:dark]"
            />
          </div>
        </div>

        {/* Notes / Used For */}
        <div className="space-y-2">
          <label
            htmlFor="tx-notes"
            className={`block text-xs font-medium ${
              noteError ? 'text-[#EF4444] font-semibold' : 'text-zinc-400'
            }`}
          >
            4.{' '}
            {isStockIn
              ? 'Notes (Optional — Supplier, DR Number, Initial Stock)'
              : 'Note / Used For (Required) *'}
          </label>

          {!isStockIn && recentUnits.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-zinc-400">
                1-Tap Recent Bus Units:
              </div>
              <div className="flex flex-wrap gap-2">
                {recentUnits.map((unit) => {
                  const isSelected = notes.trim().toLowerCase() === unit.toLowerCase();
                  return (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => {
                        setNotes(unit);
                        setNoteError(false);
                        if (errorMsg.includes('Bus Unit / Note')) {
                          setErrorMsg('');
                        }
                      }}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        isSelected
                          ? 'bg-[#EF4444]/20 border-[#EF4444] text-white'
                          : 'bg-[#262626] hover:bg-[#303030] border-[#2E2E2E] text-zinc-200'
                      }`}
                    >
                      {unit}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <input
            ref={notesInputRef}
            id="tx-notes"
            type="text"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              if (noteError) {
                setNoteError(false);
              }
              if (errorMsg.includes('Bus Unit / Note')) {
                setErrorMsg('');
              }
            }}
            placeholder={
              isStockIn
                ? 'e.g. Initial Stock, Supplier ABC / DR# 4412'
                : 'e.g. Bus L2021, Bus 79088, Shop Use'
            }
            aria-invalid={noteError}
            className={`w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border text-white placeholder:text-zinc-500 text-sm focus:outline-none transition-colors ${
              noteError
                ? 'border-2 border-[#EF4444] bg-red-500/10 ring-2 ring-[#EF4444]/25 focus:border-[#EF4444]'
                : 'border-[#2E2E2E] focus:border-[#3B82F6]'
            }`}
          />

          {noteError && !isStockIn && (
            <p className="text-xs font-semibold text-[#EF4444]">
              Please enter or tap the Bus Unit / Note (e.g., Bus L2021) before confirming.
            </p>
          )}
        </div>

        {/* Submit CTA */}
        <button
          type="submit"
          disabled={isSubmitting || isNegativeStockError || !selectedPartId}
          className={`w-full min-h-[56px] rounded-xl font-display font-bold text-base inline-flex items-center justify-center gap-2 transition-all disabled:opacity-40 ${
            isStockIn
              ? 'bg-[#22C55E] hover:bg-green-500 text-black'
              : 'bg-[#EF4444] hover:bg-red-500 text-white'
          }`}
        >
          {isStockIn ? <ArrowDownLeft className="w-5 h-5" /> : <ArrowUpRight className="w-5 h-5" />}
          {isSubmitting
            ? 'Recording...'
            : isStockIn
            ? 'Confirm Stock IN'
            : 'Confirm Stock OUT'}
        </button>
      </form>

      <BarcodeScannerModal
        isOpen={showScanner}
        title="Scan Part Barcode / SKU / Serial"
        onDetected={handleScanDetected}
        onClose={() => setShowScanner(false)}
      />
    </div>
  );
};
