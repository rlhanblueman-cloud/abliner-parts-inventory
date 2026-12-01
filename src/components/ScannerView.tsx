import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  CameraOff,
  Eye,
  Flashlight,
  Keyboard,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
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

interface CameraOption {
  id: string;
  label: string;
}

const PREFERRED_CAMERA_STORAGE_KEY = 'abliner_preferred_camera_id';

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

function stopMediaTracksInElement(elementId: string): void {
  const container = document.getElementById(elementId);
  if (!container) return;
  const videos = container.querySelectorAll('video');
  videos.forEach((video) => {
    const stream = video.srcObject as MediaStream | null;
    if (stream && typeof stream.getTracks === 'function') {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
    }
    video.srcObject = null;
  });
}

async function releaseScanner(
  scanner: Html5Qrcode | null,
  elementId: string
): Promise<void> {
  if (scanner) {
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
  stopMediaTracksInElement(elementId);
}

async function listCamerasAfterPermission(): Promise<CameraOption[]> {
  // While a stream is active, enumerateDevices returns all camera labels without opening a second stream
  if (navigator.mediaDevices?.enumerateDevices) {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices
      .filter((d) => d.kind === 'videoinput' && d.deviceId)
      .map((d, index) => ({
        id: d.deviceId,
        label: d.label?.trim() || `Camera ${index}`,
      }));
    if (videoInputs.length > 0 && videoInputs.some((v) => !v.label.startsWith('Camera '))) {
      return videoInputs;
    }
  }

  // Fallback to Html5Qrcode.getCameras() once permission has been granted
  const cams = await Html5Qrcode.getCameras();
  return cams.map((c, index) => ({
    id: c.id,
    label: c.label?.trim() || `Camera ${index}`,
  }));
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  stocks,
  onGoStockIn,
  onGoStockOut,
  onViewProduct,
  onAddNewWithCode,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const mountedRef = useRef(true);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState('');
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>(() => {
    try {
      return localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [scannedCode, setScannedCode] = useState<string | null>(null);

  const matchedItem = scannedCode ? findProductByCode(stocks, scannedCode) : undefined;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      void releaseScanner(instance, 'reader');
    };
  }, []);

  const handleStopCamera = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    await releaseScanner(instance, 'reader');
    if (mountedRef.current) {
      setCameraStatus('idle');
      setTorchSupported(false);
      setTorchOn(false);
    }
  };

  const startWithTarget = async (cameraIdOverride?: string) => {
    if (cameraStatus === 'starting') return;

    setCameraStatus('starting');
    setCameraError('');
    setTorchSupported(false);
    setTorchOn(false);

    if (scannerRef.current) {
      const prev = scannerRef.current;
      scannerRef.current = null;
      await releaseScanner(prev, 'reader');
      // Give Android camera HAL a brief moment to release the previous lens
      await new Promise((r) => setTimeout(r, 150));
    } else {
      stopMediaTracksInElement('reader');
    }

    if (!mountedRef.current) return;

    const readerEl = document.getElementById('reader');
    if (!readerEl) {
      setCameraStatus('error');
      setCameraError('DOMError: <div id="reader"> container is not mounted.');
      return;
    }

    const targetCameraId = cameraIdOverride ?? selectedCameraId;
    const cameraIdOrConfig: string | MediaTrackConstraints = targetCameraId
      ? targetCameraId
      : { facingMode: 'environment' };

    let html5QrCode: Html5Qrcode | null = null;

    try {
      html5QrCode = new Html5Qrcode('reader', {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      scannerRef.current = html5QrCode;

      const config = {
        fps: 10,
        qrbox: { width: 250, height: 250 },
      };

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
        // Per-frame decode miss; no-op
      };

      await html5QrCode.start(
        cameraIdOrConfig,
        config,
        onScanSuccess,
        onScanFailure
      );

      if (!mountedRef.current) {
        await releaseScanner(html5QrCode, 'reader');
        if (scannerRef.current === html5QrCode) {
          scannerRef.current = null;
        }
        return;
      }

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

      // Now that permission is granted, populate camera selector dropdown
      try {
        const runningSettings = html5QrCode.getRunningTrackSettings?.() as
          | { deviceId?: string }
          | undefined;
        const availableCameras = await listCamerasAfterPermission();
        if (mountedRef.current && availableCameras.length > 0) {
          setCameras(availableCameras);
          const activeId =
            targetCameraId ||
            runningSettings?.deviceId ||
            availableCameras[0].id;
          if (activeId && availableCameras.some((c) => c.id === activeId)) {
            setSelectedCameraId(activeId);
          }
        }
      } catch {
        // Camera selector enumeration optional if device restricts enumerateDevices
      }
    } catch (err) {
      console.error('Camera start failed:', err);
      await releaseScanner(html5QrCode, 'reader');
      if (scannerRef.current === html5QrCode) {
        scannerRef.current = null;
      }
      if (!mountedRef.current) return;

      // If a stale saved cameraId failed, clear it so next tap uses default facingMode
      if (targetCameraId && !cameraIdOverride) {
        setSelectedCameraId('');
        try {
          localStorage.removeItem(PREFERRED_CAMERA_STORAGE_KEY);
        } catch {
          // Ignore
        }
      }

      setCameraStatus('error');
      setCameraError(formatExactError(err));
    }
  };

  const handleStartCamera = () => {
    void startWithTarget();
  };

  const handleCameraSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newCameraId = e.target.value;
    setSelectedCameraId(newCameraId);
    try {
      if (newCameraId) {
        localStorage.setItem(PREFERRED_CAMERA_STORAGE_KEY, newCameraId);
      } else {
        localStorage.removeItem(PREFERRED_CAMERA_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures
    }
    void startWithTarget(newCameraId);
  };

  const handleRefreshCameras = async () => {
    const wasActive = cameraStatus === 'active';
    if (wasActive) {
      await handleStopCamera();
      await new Promise((r) => setTimeout(r, 150));
    }
    try {
      const cams = await Html5Qrcode.getCameras();
      const mapped = cams.map((c, index) => ({
        id: c.id,
        label: c.label?.trim() || `Camera ${index}`,
      }));
      setCameras(mapped);
      if (mapped.length > 0) {
        const nextId =
          mapped.find((c) => c.id === selectedCameraId)?.id || mapped[0].id;
        setSelectedCameraId(nextId);
        void startWithTarget(nextId);
      }
    } catch (err) {
      setCameraStatus('error');
      setCameraError(formatExactError(err));
    }
  };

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
            Works 100% offline. Matches PartID (SKU), Serial, or Barcode.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {cameraStatus === 'active' && torchSupported && (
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
          {cameraStatus === 'active' && (
            <button
              type="button"
              onClick={handleStopCamera}
              className="min-h-[44px] px-4 rounded-xl bg-[#1E1E1E] border border-[#2E2E2E] text-sm font-medium text-zinc-200 hover:bg-[#262626] inline-flex items-center gap-2 transition-colors"
            >
              <CameraOff className="w-4 h-4" />
              Stop Camera
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Camera Selector + Camera Box + Manual Input */}
        <div className="lg:col-span-7 space-y-4">
          {/* Camera Selector Dropdown (shown after permission / cameras discovered) */}
          {cameras.length > 0 && (
            <div className="rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="scanner-camera-select"
                  className="flex items-center gap-2 text-xs font-medium text-zinc-400"
                >
                  <SwitchCamera className="w-4 h-4 text-[#3B82F6]" />
                  Switch Camera Lens ({cameras.length} detected)
                </label>
                <button
                  type="button"
                  onClick={handleRefreshCameras}
                  className="text-xs font-semibold text-[#3B82F6] hover:underline"
                >
                  Refresh List
                </button>
              </div>
              <select
                id="scanner-camera-select"
                value={selectedCameraId}
                onChange={handleCameraSelectChange}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm font-medium focus:outline-none focus:border-[#3B82F6]"
              >
                {cameras.map((cam, idx) => (
                  <option key={cam.id} value={cam.id}>
                    {`Camera ${idx}: ${cam.label}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative w-full min-h-[300px] rounded-2xl overflow-hidden bg-[#1E1E1E] border border-[#2E2E2E]">
            <div id="reader" className="w-full min-h-[300px]" />

            {cameraStatus === 'idle' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#1E1E1E] p-6 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[#121212] border border-[#2E2E2E] flex items-center justify-center">
                  <Camera className="w-7 h-7 text-[#3B82F6]" />
                </div>
                <div className="space-y-1">
                  <p className="text-base font-display font-bold text-white">
                    Camera Ready
                  </p>
                  <p className="text-xs text-zinc-400 max-w-xs">
                    Tap Start Camera to scan EAN-13, EAN-8, UPC, CODE-128, CODE-39, or QR codes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="min-h-[52px] px-6 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <Camera className="w-5 h-5" />
                  Start Camera
                </button>
              </div>
            )}

            {cameraStatus === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1E1E1E]/95 p-6 text-center">
                <Camera className="w-10 h-10 text-[#3B82F6] animate-pulse" />
                <p className="text-sm font-medium text-zinc-200">
                  Starting camera...
                </p>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#1E1E1E] p-6 text-center">
                <Camera className="w-10 h-10 text-red-500" />
                <div className="max-w-md rounded-xl bg-red-500/10 border border-red-500/40 px-4 py-3">
                  <p className="text-sm font-mono font-semibold text-red-500 break-words">
                    {cameraError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="min-h-[50px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  Start Camera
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
                Tap Start Camera to scan any barcode or QR label, or enter a PartID / Serial manually to jump directly to Stock IN or Stock OUT.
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
