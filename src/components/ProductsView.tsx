import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Barcode,
  Edit3,
  Eye,
  Filter,
  Package,
  Plus,
  ScanBarcode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_CATEGORIES, DEFAULT_UNITS, StockItem } from '../types/inventory';
import {
  formatQty,
  generateNextFallbackSerial,
  generateNextPartId,
} from '../utils/formatters';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface ProductsViewProps {
  stocks: StockItem[];
  categories: string[];
  lowStockFilterOnly: boolean;
  onToggleLowStockFilter: (val: boolean) => void;
  prefillBarcodeCode?: string | null;
  onClearPrefillBarcode?: () => void;
  initialViewProduct?: StockItem | null;
  onClearInitialViewProduct?: () => void;
  onSaveProduct: (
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
    newCategory?: string
  ) => Promise<void>;
  onDeleteProduct: (partId: string) => Promise<void>;
  onQuickStockIn: (partId: string) => void;
  onQuickStockOut: (partId: string) => void;
}

interface FormState {
  partId: string;
  category: string;
  newCategory: string;
  parts: string;
  serial: string;
  unit: string;
  customUnit: string;
  currentStocks: string;
  totalStockIn: string;
  totalStockOut: string;
  minStockAlert: string;
  barcode: string;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  stocks,
  categories,
  lowStockFilterOnly,
  onToggleLowStockFilter,
  prefillBarcodeCode,
  onClearPrefillBarcode,
  initialViewProduct,
  onClearInitialViewProduct,
  onSaveProduct,
  onDeleteProduct,
  onQuickStockIn,
  onQuickStockOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [viewingItem, setViewingItem] = useState<StockItem | null>(null);
  const [deletingItem, setDeletingItem] = useState<StockItem | null>(null);
  const [scannerTarget, setScannerTarget] = useState<'search' | 'barcode' | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [form, setForm] = useState<FormState>({
    partId: '',
    category: categories[0] || DEFAULT_CATEGORIES[0],
    newCategory: '',
    parts: '',
    serial: '',
    unit: 'pcs',
    customUnit: '',
    currentStocks: '0',
    totalStockIn: '0',
    totalStockOut: '0',
    minStockAlert: '5',
    barcode: '',
  });

  // Fixed 4 categories only (Mechanical, Painter, Tinsmith, Electrical - A/C)
  const fixedCategories = useMemo(
    () => (categories.length > 0 ? categories : DEFAULT_CATEGORIES),
    [categories]
  );

  // Open product details if routed from Scanner
  useEffect(() => {
    if (initialViewProduct) {
      setViewingItem(initialViewProduct);
      onClearInitialViewProduct?.();
    }
  }, [initialViewProduct, onClearInitialViewProduct]);

  // Open Add Product modal pre-filled with scanned code if routed from Scanner
  useEffect(() => {
    if (prefillBarcodeCode) {
      const nextPartId = generateNextPartId(stocks);
      setEditingItem(null);
      setForm({
        partId: nextPartId,
        category: fixedCategories[0] || DEFAULT_CATEGORIES[0],
        newCategory: '',
        parts: '',
        serial: '',
        unit: 'pcs',
        customUnit: '',
        currentStocks: '0',
        totalStockIn: '0',
        totalStockOut: '0',
        minStockAlert: '5',
        barcode: prefillBarcodeCode,
      });
      setFormError('');
      setShowFormModal(true);
      onClearPrefillBarcode?.();
    }
  }, [prefillBarcodeCode, stocks, fixedCategories, onClearPrefillBarcode]);

  const filteredStocks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stocks.filter((item) => {
      if (lowStockFilterOnly && item.currentStocks > item.minStockAlert) {
        return false;
      }
      if (
        selectedCategory !== 'ALL' &&
        (item.category || '').trim().toLowerCase() !== selectedCategory.trim().toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.parts.toLowerCase().includes(q) ||
        item.partId.toLowerCase().includes(q) ||
        item.serial.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.barcode && item.barcode.toLowerCase().includes(q))
      );
    });
  }, [stocks, searchQuery, selectedCategory, lowStockFilterOnly]);

  const openAddModal = () => {
    const nextPartId = generateNextPartId(stocks);
    setEditingItem(null);
    setForm({
      partId: nextPartId,
      category: fixedCategories[0] || DEFAULT_CATEGORIES[0],
      newCategory: '',
      parts: '',
      serial: '',
      unit: 'pcs',
      customUnit: '',
      currentStocks: '0',
      totalStockIn: '0',
      totalStockOut: '0',
      minStockAlert: '5',
      barcode: '',
    });
    setFormError('');
    setShowFormModal(true);
  };

  const openEditModal = (item: StockItem) => {
    const isStandardUnit = DEFAULT_UNITS.includes(item.unit);
    const matchedCategory = fixedCategories.find(
      (cat) => cat.trim().toLowerCase() === (item.category || '').trim().toLowerCase()
    );
    setEditingItem(item);
    setForm({
      partId: item.partId,
      category: matchedCategory ?? '__NEW__',
      newCategory: matchedCategory ? '' : item.category,
      parts: item.parts,
      serial: item.serial,
      unit: isStandardUnit ? item.unit : '__CUSTOM__',
      customUnit: isStandardUnit ? '' : item.unit,
      currentStocks: String(item.currentStocks),
      totalStockIn: String(item.totalStockIn),
      totalStockOut: String(item.totalStockOut),
      minStockAlert: String(item.minStockAlert),
      barcode: item.barcode || '',
    });
    setFormError('');
    setShowFormModal(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const partsName = form.parts.trim();
    if (!partsName) {
      setFormError('Product Name (Parts) is required.');
      return;
    }

    const finalCategory =
      form.category === '__NEW__' ? form.newCategory.trim() : form.category.trim();
    if (!finalCategory) {
      setFormError('Please select or enter a Category.');
      return;
    }

    const finalUnit =
      form.unit === '__CUSTOM__' ? form.customUnit.trim() : form.unit.trim();
    if (!finalUnit) {
      setFormError('Please select or enter a Unit.');
      return;
    }

    const currentNum = Number(form.currentStocks);
    const minAlertNum = Number(form.minStockAlert);
    if (!Number.isFinite(currentNum) || currentNum < 0) {
      setFormError('Current Stocks must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(minAlertNum) || minAlertNum < 0) {
      setFormError('Minimum Stock Alert must be 0 or greater.');
      return;
    }

    setIsSaving(true);
    try {
      const isEdit = Boolean(editingItem);
      const nextSerial = form.serial.trim();
      await onSaveProduct(
        {
          partId: form.partId.trim() || generateNextPartId(stocks),
          category: finalCategory,
          parts: partsName,
          serial: nextSerial,
          unit: finalUnit,
          currentStocks: currentNum,
          totalStockIn: isEdit ? Number(form.totalStockIn) || 0 : currentNum,
          totalStockOut: isEdit ? Number(form.totalStockOut) || 0 : 0,
          minStockAlert: minAlertNum,
          barcode: form.barcode.trim(),
        },
        isEdit,
        form.category === '__NEW__' ? finalCategory : undefined
      );
      setShowFormModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setIsSaving(false);
    }
  };

  const fallbackSerialPreview = useMemo(
    () => generateNextFallbackSerial(stocks, editingItem?.partId),
    [stocks, editingItem]
  );

  return (
    <div className="space-y-4">
      {/* Header & Add Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Products &amp; Parts
          </h2>
          <p className="text-sm text-zinc-400 mt-0.5">
            {filteredStocks.length} of {stocks.length} parts shown
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="min-h-[50px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-5 h-5" />
          Add New Part
        </button>
      </div>

      {/* Search & Filters */}
      <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-3.5 space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Parts, SKU, Serial, Category, or Barcode..."
              className="w-full min-h-[48px] pl-10 pr-9 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white placeholder:text-zinc-500 text-sm focus:outline-none focus:border-[#3B82F6]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setScannerTarget('search')}
            className="min-h-[48px] min-w-[48px] px-3.5 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-[#3B82F6] inline-flex items-center justify-center gap-2 text-sm font-semibold shrink-0 transition-colors"
            title="Scan barcode to search"
          >
            <ScanBarcode className="w-5 h-5" />
            <span className="hidden sm:inline">Scan</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Filter className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-[#121212] border border-[#2E2E2E] text-sm text-white focus:outline-none focus:border-[#3B82F6]"
            >
              <option value="ALL">All Categories</option>
              {fixedCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => onToggleLowStockFilter(!lowStockFilterOnly)}
            className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 border transition-colors whitespace-nowrap shrink-0 ${
              lowStockFilterOnly
                ? 'bg-[#F97316]/20 border-[#F97316] text-[#F97316]'
                : 'bg-[#121212] border-[#2E2E2E] text-zinc-300 hover:bg-[#262626]'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            Low Stock Only
          </button>
        </div>
      </div>

      {/* Product List */}
      {filteredStocks.length === 0 ? (
        <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-8 text-center space-y-3">
          <Package className="w-10 h-10 text-zinc-500 mx-auto" />
          <h3 className="font-display text-lg font-bold text-white">No Parts Found</h3>
          <p className="text-sm text-zinc-400 max-w-md mx-auto">
            {stocks.length === 0
              ? 'Your inventory is empty. Tap "Add New Part" to create your first item, or import data in Settings.'
              : 'No parts match your current search or category filters.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredStocks.map((item) => {
            const isLow = item.currentStocks <= item.minStockAlert;
            return (
              <div
                key={item.partId}
                className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-4 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-bold text-white break-words">
                        {item.parts}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                        <span className="font-mono text-[#3B82F6] font-semibold">
                          {item.partId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.category}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono tabular-nums text-2xl font-bold leading-none ${
                          isLow ? 'text-[#F97316]' : 'text-white'
                        }`}
                      >
                        {formatQty(item.currentStocks)}
                      </div>
                      <div className="text-xs text-zinc-400 mt-1">{item.unit}</div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-[#2E2E2E] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        Serial: <span className="font-mono text-zinc-200">{item.serial}</span>
                      </span>
                      {item.barcode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Barcode: <span className="font-mono text-zinc-200">{item.barcode}</span>
                          </span>
                        </>
                      )}
                    </div>

                    {isLow && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F97316]/15 border border-[#F97316]/40 text-[#F97316] font-bold text-[11px]">
                        <AlertTriangle className="w-3 h-3" />
                        LOW STOCK
                      </span>
                    )}
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onQuickStockIn(item.partId)}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/30 text-[#22C55E] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    IN
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickStockOut(item.partId)}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#EF4444]/15 hover:bg-[#EF4444]/25 border border-[#EF4444]/30 text-[#EF4444] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    OUT
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingItem(item)}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 inline-flex items-center justify-center transition-colors"
                    aria-label={`View ${item.parts}`}
                    title="View details"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 inline-flex items-center justify-center transition-colors"
                    aria-label={`Edit ${item.parts}`}
                    title="Edit part"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingItem(item)}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#262626] hover:bg-[#EF4444]/20 text-zinc-400 hover:text-[#EF4444] inline-flex items-center justify-center transition-colors"
                    aria-label={`Delete ${item.parts}`}
                    title="Delete part"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 pb-safe max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="font-display text-xl font-bold text-white">
                {editingItem ? 'Edit Part' : 'Add New Part'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#262626] text-zinc-300 hover:text-white"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444] text-sm font-medium">
                {formError}
              </div>
            )}

            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    PartID (Auto SKU)
                  </label>
                  <input
                    type="text"
                    value={form.partId}
                    readOnly
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-[#3B82F6] font-mono font-bold text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Unit
                  </label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6]"
                  >
                    {DEFAULT_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value="__CUSTOM__">+ Custom Unit</option>
                  </select>
                </div>
              </div>

              {form.unit === '__CUSTOM__' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Custom Unit Name
                  </label>
                  <input
                    type="text"
                    value={form.customUnit}
                    onChange={(e) => setForm((f) => ({ ...f, customUnit: e.target.value }))}
                    placeholder="e.g. drum, tube, pack"
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Parts (Product Name) *
                </label>
                <input
                  type="text"
                  required
                  value={form.parts}
                  onChange={(e) => setForm((f) => ({ ...f, parts: e.target.value }))}
                  placeholder="e.g. Compressor Magnetic Clutch 24V"
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Category *
                </label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6]"
                >
                  {fixedCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="__NEW__">+ Custom Category</option>
                </select>
              </div>

              {form.category === '__NEW__' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    New Category Name *
                  </label>
                  <input
                    type="text"
                    value={form.newCategory}
                    onChange={(e) => setForm((f) => ({ ...f, newCategory: e.target.value }))}
                    placeholder="e.g. Air Conditioning"
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Serial (Optional — leave blank for auto {fallbackSerialPreview})
                </label>
                <input
                  type="text"
                  value={form.serial}
                  onChange={(e) => setForm((f) => ({ ...f, serial: e.target.value }))}
                  placeholder={`Leave blank for ${fallbackSerialPreview} or enter mfg serial`}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white font-mono text-sm focus:outline-none focus:border-[#3B82F6]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Barcode (Optional — scan or type custom barcode)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                    placeholder="Scan or type EAN / UPC / Code-128 / QR"
                    className="flex-1 min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white font-mono text-sm focus:outline-none focus:border-[#3B82F6]"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('barcode')}
                    className="min-h-[48px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] text-[#3B82F6] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Barcode className="w-4 h-4" />
                    Scan
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Current Stocks
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    value={form.currentStocks}
                    onChange={(e) => setForm((f) => ({ ...f, currentStocks: e.target.value }))}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white font-mono text-base font-bold focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Minimum Stock Alert
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    value={form.minStockAlert}
                    onChange={(e) => setForm((f) => ({ ...f, minStockAlert: e.target.value }))}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white font-mono text-base font-bold focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              </div>

              {editingItem && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Total Stock IN
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      inputMode="decimal"
                      value={form.totalStockIn}
                      onChange={(e) => setForm((f) => ({ ...f, totalStockIn: e.target.value }))}
                      className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-[#22C55E] font-mono text-sm font-bold focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                      Total Stock OUT
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      inputMode="decimal"
                      value={form.totalStockOut}
                      onChange={(e) => setForm((f) => ({ ...f, totalStockOut: e.target.value }))}
                      className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-[#EF4444] font-mono text-sm font-bold focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="flex-1 min-h-[50px] rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 font-semibold text-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 min-h-[50px] rounded-xl bg-[#3B82F6] hover:bg-blue-600 disabled:opacity-50 text-white font-bold text-sm transition-colors"
                >
                  {isSaving ? 'Saving...' : editingItem ? 'Save Changes' : 'Create Part'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Detail Modal */}
      {viewingItem && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 pb-safe max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-xs text-[#3B82F6] font-bold">
                  {viewingItem.partId}
                </div>
                <h3 className="font-display text-xl font-bold text-white mt-0.5">
                  {viewingItem.parts}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">{viewingItem.category}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingItem(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#262626] text-zinc-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 border-y border-[#2E2E2E] py-4">
              <div>
                <div className="text-xs text-zinc-400">Current Stocks</div>
                <div
                  className={`font-mono tabular-nums text-2xl font-bold mt-0.5 ${
                    viewingItem.currentStocks <= viewingItem.minStockAlert
                      ? 'text-[#F97316]'
                      : 'text-white'
                  }`}
                >
                  {formatQty(viewingItem.currentStocks)} {viewingItem.unit}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-400">Min Stock Alert</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-zinc-300 mt-0.5">
                  {formatQty(viewingItem.minStockAlert)} {viewingItem.unit}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-400">Total Stock IN</div>
                <div className="font-mono tabular-nums text-lg font-bold text-[#22C55E] mt-0.5">
                  {formatQty(viewingItem.totalStockIn)} {viewingItem.unit}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-400">Total Stock OUT</div>
                <div className="font-mono tabular-nums text-lg font-bold text-[#EF4444] mt-0.5">
                  {formatQty(viewingItem.totalStockOut)} {viewingItem.unit}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-zinc-400">Serial</span>
                <span className="font-mono text-white">{viewingItem.serial}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-zinc-400">Barcode</span>
                <span className="font-mono text-white">
                  {viewingItem.barcode || 'Not assigned'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-zinc-400">Sync Status</span>
                <span className="text-zinc-200 capitalize">{viewingItem.syncStatus}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  const id = viewingItem.partId;
                  setViewingItem(null);
                  onQuickStockIn(id);
                }}
                className="min-h-[50px] rounded-xl bg-[#22C55E] text-black font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                <ArrowDownLeft className="w-4 h-4" />
                Stock IN
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = viewingItem.partId;
                  setViewingItem(null);
                  onQuickStockOut(id);
                }}
                className="min-h-[50px] rounded-xl bg-[#EF4444] text-white font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                <ArrowUpRight className="w-4 h-4" />
                Stock OUT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">Delete Part?</h3>
            <p className="text-sm text-zinc-300">
              Remove <span className="font-semibold text-white">{deletingItem.parts}</span> (
              <span className="font-mono text-[#3B82F6]">{deletingItem.partId}</span>) from local
              inventory? Existing history logs are preserved.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="flex-1 min-h-[48px] rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 font-semibold text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = deletingItem.partId;
                  setDeletingItem(null);
                  await onDeleteProduct(id);
                }}
                className="flex-1 min-h-[48px] rounded-xl bg-[#EF4444] hover:bg-red-500 text-white font-bold text-sm"
              >
                Delete Part
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reusable Scanner Modal */}
      <BarcodeScannerModal
        isOpen={scannerTarget !== null}
        title={
          scannerTarget === 'barcode'
            ? 'Assign Barcode to Part'
            : 'Scan Part to Search'
        }
        onDetected={(code) => {
          if (scannerTarget === 'barcode') {
            setForm((f) => ({ ...f, barcode: code }));
          } else if (scannerTarget === 'search') {
            setSearchQuery(code);
          }
          setScannerTarget(null);
        }}
        onClose={() => setScannerTarget(null)}
      />
    </div>
  );
};
