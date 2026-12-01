import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  Eye,
  Flashlight,
  Keyboard,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  XCircle,
} from 'lucide-react';
import { StockItem } from '../types/inventory';
import { findProductByCode, formatQty } from '../utils/formatters';

interface ScannerViewProps {
  stocks: StockItem[];
  onGoStockIn: (partId: string) => void;
  onGoStockOut: (partId: string) => void;
  onViewProduct: (item: StockItem) => void;
  onAddNewWithCode: (code: string) => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.QR_CODE,
];

function formatExactError(err: unknown): string {
  if (err && typeof err === 'object') {
    const errObj = err as { name?: unknown; message?: unknown };
    const name = typeof errObj.name === 'string' && errObj.name ? errObj.name : 'Error';
    const message =
      typeof errObj.message === 'string' && errObj.message
        ? errObj.message
        : String(err);
    return `${name}: ${message}`;
  }
  return `Error: ${String(err)}`;
}

async function stopAndClearScanner(scanner: Html5Qrcode | null): Promise<void> {
  if (!scanner) return;
  try {
    await scanner.stop().catch(() => {});
  } catch {
    // stop() throws synchronously if scanner is not running
  }
  try {
    scanner.clear();
  } catch {
    // Ignore if DOM was already cleared
  }
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  stocks,
  onGoStockIn,
  onGoStockOut,
  onViewProduct,
  onAddNewWithCode,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lifecycleLockRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(true);
  const runIdRef = useRef(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState('');
  const [activeCameraLabel, setActiveCameraLabel] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [scannedCode, setScannedCode] = useState<string | null>(null);

  const matchedItem = scannedCode ? findProductByCode(stocks, scannedCode) : undefined;

  const startCamera = useCallback(async () => {
    const myRunId = ++runIdRef.current;

    const task = async () => {
      // Clean up any existing scanner instance before starting a new one
      if (scannerRef.current) {
        const prev = scannerRef.current;
        scannerRef.current = null;
        await stopAndClearScanner(prev);
      }

      if (!mountedRef.current || myRunId !== runIdRef.current) return;

      setCameraActive(false);
      setCameraStatus('starting');
      setCameraError('');
      setActiveCameraLabel('');
      setTorchSupported(false);
      setTorchOn(false);

      // Ensure <div id="reader"> is rendered in the DOM
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 60));
      });

      if (!mountedRef.current || myRunId !== runIdRef.current) return;

      const readerEl = document.getElementById('reader');
      if (!readerEl) {
        setCameraStatus('error');
        setCameraError('DOMError: <div id="reader"> container is not mounted in the DOM.');
        return;
      }

      let html5QrCode: Html5Qrcode | null = null;

      try {
        // 1. Get available cameras first
        const cameras = await Html5Qrcode.getCameras();
        if (!mountedRef.current || myRunId !== runIdRef.current) return;

        if (!cameras || cameras.length === 0) {
          const noCamErr = new Error('No cameras returned by Html5Qrcode.getCameras().');
          noCamErr.name = 'NotFoundError';
          throw noCamErr;
        }

        // Brief pause so hardware camera released by getCameras() is ready for start()
        await new Promise((r) => setTimeout(r, 150));
        if (!mountedRef.current || myRunId !== runIdRef.current) return;

        // Pick back/environment camera on mobile, or cameras[0] on laptops/webcams
        const backCam = cameras.find((c) =>
          /back|rear|environment/i.test(c.label || '')
        );
        const chosenCam = backCam ?? cameras[0];
        const cameraId = chosenCam.id;

        html5QrCode = new Html5Qrcode('reader', {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        });
        scannerRef.current = html5QrCode;

        const onScanSuccess = (decodedText: string) => {
          const clean = decodedText.trim();
          if (!clean) return;
          setScannedCode(clean);
          setManualInput(clean);
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(80);
          }
        };

        const onScanFailure = () => {
          // Per-frame decode miss
        };

        await html5QrCode.start(
          cameraId,
          {
            fps: 10,
            qrbox: { width: 250, height: 250 },
          },
          onScanSuccess,
          onScanFailure
        );

        if (!mountedRef.current || myRunId !== runIdRef.current) {
          await stopAndClearScanner(html5QrCode);
          if (scannerRef.current === html5QrCode) {
            scannerRef.current = null;
          }
          return;
        }

        setActiveCameraLabel(chosenCam.label || cameraId);
        setCameraActive(true);
        setCameraStatus('active');

        try {
          const caps = html5QrCode.getRunningTrackCapabilities?.() as
            | { torch?: boolean }
            | undefined;
          if (caps && caps.torch) {
            setTorchSupported(true);
          }
        } catch {
          // Torch capability optional
        }
      } catch (err) {
        console.error('Scanner startup failed:', err);
        if (html5QrCode) {
          await stopAndClearScanner(html5QrCode);
          if (scannerRef.current === html5QrCode) {
            scannerRef.current = null;
          }
        }
        if (!mountedRef.current || myRunId !== runIdRef.current) return;
        setCameraActive(false);
        setCameraStatus('error');
        setCameraError(formatExactError(err));
      }
    };

    lifecycleLockRef.current = lifecycleLockRef.current.then(task, task);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    startCamera();

    return () => {
      mountedRef.current = false;
      runIdRef.current += 1;
      const instance = scannerRef.current;
      scannerRef.current = null;
      lifecycleLockRef.current = lifecycleLockRef.current.then(
        () => stopAndClearScanner(instance),
        () => stopAndClearScanner(instance)
      );
    };
  }, [startCamera]);

  const handleToggleTorch = async () => {
    if (!scannerRef.current || !torchSupported) return;
    try {
      const next = !torchOn;
      await scannerRef.current.applyVideoConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if device refuses torch
    }
  };

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualInput.trim();
    if (!cleaned) return;
    setScannedCode(cleaned);
  };

  const handleClearResult = () => {
    setScannedCode(null);
    setManualInput('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Barcode &amp; QR Scanner
          </h2>
          <p className="text-sm text-zinc-400 mt-0.5">
            {activeCameraLabel
              ? `Camera: ${activeCameraLabel}`
              : 'Works 100% offline. Matches PartID (SKU), Serial, or Barcode.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {cameraActive && torchSupported && (
            <button
              type="button"
              onClick={handleToggleTorch}
              className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
                torchOn
                  ? 'bg-[#F97316] text-white'
                  : 'bg-[#1E1E1E] border border-[#2E2E2E] text-zinc-200 hover:bg-[#262626]'
              }`}
            >
              <Flashlight className="w-4 h-4" />
              {torchOn ? 'Flashlight On' : 'Flashlight'}
            </button>
          )}
          <button
            type="button"
            onClick={() => startCamera()}
            className="min-h-[44px] px-4 rounded-xl bg-[#1E1E1E] border border-[#2E2E2E] text-sm font-medium text-zinc-200 hover:bg-[#262626] inline-flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            {cameraActive ? 'Restart Camera' : 'Start Camera'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Camera + Manual Input */}
        <div className="lg:col-span-7 space-y-4">
          <div className="relative w-full min-h-[300px] rounded-2xl overflow-hidden bg-[#1E1E1E] border border-[#2E2E2E]">
            {/* Dedicated block container for html5-qrcode */}
            <div id="reader" className="w-full min-h-[300px]" />

            {cameraStatus === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1E1E1E]/95 p-6 text-center">
                <Camera className="w-10 h-10 text-[#3B82F6] animate-pulse" />
                <p className="text-sm font-medium text-zinc-200">
                  Starting camera scanner...
                </p>
                <p className="text-xs text-zinc-400">
                  Supports EAN-13, EAN-8, UPC-A, UPC-E, CODE-128, CODE-39, QR
                </p>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1E1E1E] p-6 text-center">
                <Camera className="w-10 h-10 text-red-500" />
                <div className="max-w-md rounded-xl bg-red-500/10 border border-red-500/40 px-4 py-3">
                  <p className="text-sm font-mono font-semibold text-red-500 break-words">
                    {cameraError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startCamera()}
                  className="min-h-[48px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  Start / Retry Camera
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleManualLookup}
            className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-4 space-y-3"
          >
            <label
              htmlFor="scanner-manual-input"
              className="flex items-center gap-2 text-sm font-medium text-zinc-300"
            >
              <Keyboard className="w-4 h-4 text-[#3B82F6]" />
              Manual Code / Hardware Scanner Input
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="scanner-manual-input"
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Type SKU-1000, PartID-001, Serial, or Barcode"
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white placeholder:text-zinc-500 font-mono text-sm focus:outline-none focus:border-[#3B82F6]"
              />
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="min-h-[48px] px-6 rounded-xl bg-[#3B82F6] hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Find Part
              </button>
            </div>
          </form>
        </div>

        {/* Right: Scan Result Panel */}
        <div className="lg:col-span-5">
          {!scannedCode ? (
            <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#121212] border border-[#2E2E2E] flex items-center justify-center mx-auto">
                <ScanBarcode className="w-6 h-6 text-[#3B82F6]" />
              </div>
              <h3 className="font-display text-lg font-bold text-white">Ready to Scan</h3>
              <p className="text-sm text-zinc-400">
                Scan any barcode or QR label, or enter a PartID / Serial manually to jump directly to Stock IN or Stock OUT.
              </p>
              <div className="pt-2 text-xs text-zinc-500">
                Formats: EAN-13 · EAN-8 · UPC-A · UPC-E · CODE-128 · CODE-39 · QR
              </div>
            </div>
          ) : matchedItem ? (
            <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-mono text-[#3B82F6] font-semibold">
                    Matched · {scannedCode}
                  </div>
                  <h3 className="font-display text-xl font-bold text-white mt-1 break-words">
                    {matchedItem.parts}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400 mt-1.5">
                    <span className="font-mono text-zinc-300">{matchedItem.partId}</span>
                    <span aria-hidden="true">·</span>
                    <span>{matchedItem.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{matchedItem.serial}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearResult}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-[#262626] shrink-0"
                  aria-label="Clear scan result"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 py-3 border-y border-[#2E2E2E]">
                <div>
                  <div className="text-xs text-zinc-400">Current Stocks</div>
                  <div
                    className={`font-mono tabular-nums text-2xl font-bold mt-0.5 ${
                      matchedItem.currentStocks <= matchedItem.minStockAlert
                        ? 'text-[#F97316]'
                        : 'text-white'
                    }`}
                  >
                    {formatQty(matchedItem.currentStocks)}{' '}
                    <span className="text-sm font-normal text-zinc-400">{matchedItem.unit}</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-400">Min Alert Level</div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-zinc-300 mt-0.5">
                    {formatQty(matchedItem.minStockAlert)}{' '}
                    <span className="text-sm font-normal text-zinc-400">{matchedItem.unit}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onGoStockIn(matchedItem.partId)}
                  className="min-h-[52px] px-4 rounded-xl bg-[#22C55E] hover:bg-green-500 text-black font-bold text-base inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <ArrowDownLeft className="w-5 h-5" />
                  Stock IN
                </button>
                <button
                  type="button"
                  onClick={() => onGoStockOut(matchedItem.partId)}
                  className="min-h-[52px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-500 text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <ArrowUpRight className="w-5 h-5" />
                  Stock OUT
                </button>
              </div>

              <button
                type="button"
                onClick={() => onViewProduct(matchedItem)}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Eye className="w-4 h-4" />
                View Full Product Details
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[#F97316]">No Matching Part Found</div>
                  <h3 className="font-display text-lg font-bold text-white mt-1 font-mono break-all">
                    {scannedCode}
                  </h3>
                  <p className="text-sm text-zinc-400 mt-1">
                    No product in local storage matches this PartID, Serial, or Barcode.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearResult}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-[#262626] shrink-0"
                  aria-label="Clear scan result"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => onAddNewWithCode(scannedCode)}
                className="w-full min-h-[52px] px-4 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors"
              >
                <PackagePlus className="w-5 h-5" />
                Add New Part with This Code
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
