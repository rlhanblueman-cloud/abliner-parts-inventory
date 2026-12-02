import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  Flashlight,
  Keyboard,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  SwitchCamera,
  X,
  XCircle,
} from 'lucide-react';
import { StockItem } from '../types/inventory';
import {
  CameraDeviceOption,
  ContinuousDecodeHandle,
  enumerateVideoCameras,
  formatCameraError,
  startCanvasVideoScanner,
  stopMediaStream,
} from '../utils/barcodeScanner';
import {
  findProductByCode,
  formatQty,
  getTodayMMDDYYYY,
  roundQty,
} from '../utils/formatters';
import { getRecentBusUnits, saveRecentBusUnit } from '../utils/recentBusUnits';
import {
  playNotFoundErrorTone,
  playSuccessBeep,
  unlockScannerAudio,
} from '../utils/scannerFeedback';

interface ScannerViewProps {
  stocks: StockItem[];
  onGoStockIn: (partId: string) => void;
  onGoStockOut: (partId: string) => void;
  onQuickStockIn: (params: {
    partId: string;
    quantity: number;
    date: string;
    notes: string;
  }) => Promise<void>;
  onQuickStockOut: (params: {
    partId: string;
    quantity: number;
    date: string;
    notes: string;
  }) => Promise<void>;
  onViewProduct: (item: StockItem) => void;
  onAddNewWithCode: (code: string) => void;
}

const PREFERRED_CAMERA_STORAGE_KEY = 'abliner_preferred_camera_id';

export const ScannerView: React.FC<ScannerViewProps> = ({
  stocks,
  onGoStockIn,
  onGoStockOut,
  onQuickStockIn,
  onQuickStockOut,
  onViewProduct,
  onAddNewWithCode,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decoderRef = useRef<ContinuousDecodeHandle | null>(null);
  const mountedRef = useRef(true);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const flashTimerRef = useRef<number | null>(null);
  const modalNotesRef = useRef<HTMLInputElement | null>(null);
  const stocksRef = useRef(stocks);
  stocksRef.current = stocks;

  const [cameraStatus, setCameraStatus] = useState<
    'idle' | 'starting' | 'active' | 'paused' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState('');
  const [cameras, setCameras] = useState<CameraDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => {
    try {
      return localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [decoderEngine, setDecoderEngine] = useState<'native' | 'zxing' | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [activeCameraLabel, setActiveCameraLabel] = useState<string>('');
  const [manualInput, setManualInput] = useState('');
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const [scanFlash, setScanFlash] = useState<'success' | 'error' | null>(null);
  const [showActionModal, setShowActionModal] = useState(false);

  // Quick Stock IN / Stock OUT state inside the centered scan modal
  const [modalMode, setModalMode] = useState<'choose' | 'in' | 'out' | 'done'>('choose');
  const [modalQty, setModalQty] = useState('1');
  const [modalNotes, setModalNotes] = useState('');
  const [modalNoteError, setModalNoteError] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalSuccessText, setModalSuccessText] = useState('');
  const [isModalSubmitting, setIsModalSubmitting] = useState(false);
  const [recentUnits, setRecentUnits] = useState<string[]>(() => getRecentBusUnits());

  const matchedItem = scannedCode ? findProductByCode(stocks, scannedCode) : undefined;

  const syncVideoDimensions = () => {
    const el = videoRef.current;
    if (!el) return;
    const width = el.videoWidth || 0;
    const height = el.videoHeight || 0;
    setVideoDimensions((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  };

  const cleanupActiveStream = (clearCanvas = true) => {
    if (decoderRef.current) {
      decoderRef.current.stop();
      decoderRef.current = null;
    }
    if (streamRef.current) {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (clearCanvas && canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      cleanupActiveStream();
    };
  }, []);

  useEffect(() => {
    if (cameraStatus !== 'active') return;
    syncVideoDimensions();
    const timer = window.setInterval(syncVideoDimensions, 400);
    return () => window.clearInterval(timer);
  }, [cameraStatus]);

  const handleStopCamera = () => {
    cleanupActiveStream(true);
    if (mountedRef.current) {
      setCameraStatus('idle');
      setDecoderEngine(null);
      setTorchSupported(false);
      setTorchOn(false);
      setScanFlash(null);
      setVideoDimensions({ width: 0, height: 0 });
      setActiveCameraLabel('');
    }
  };

  const handleBarcodeDetected = (rawCode: string, fromCamera: boolean) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;

    const matched = findProductByCode(stocksRef.current, code);

    if (fromCamera) {
      // Pause the camera immediately while preserving the frozen frame on <canvas>
      cleanupActiveStream(false);
      setCameraStatus('paused');
      setTorchSupported(false);
      setTorchOn(false);
    }

    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }

    setScannedCode(code);
    setManualInput(code);

    if (matched) {
      playSuccessBeep();
      setScanFlash('success');
      setModalMode('choose');
      setModalQty('1');
      setModalNotes('');
      setModalNoteError(false);
      setModalError('');
      setModalSuccessText('');
      setRecentUnits(getRecentBusUnits());
      setShowActionModal(true);
      flashTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setScanFlash(null);
        }
      }, 1400);
    } else {
      playNotFoundErrorTone();
      setScanFlash('error');
      setShowActionModal(false);
      flashTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setScanFlash(null);
        }
      }, 1800);
    }
  };

  const startCameraStream = async (deviceIdOverride?: string) => {
    if (cameraStatus === 'starting') return;

    unlockScannerAudio();
    setCameraStatus('starting');
    setCameraError('');
    setDecoderEngine(null);
    setTorchSupported(false);
    setTorchOn(false);
    setScanFlash(null);
    setShowActionModal(false);

    // Stop any previous stream tracks synchronously so the user gesture is preserved
    cleanupActiveStream(true);

    if (!mountedRef.current) return;

    const videoEl = videoRef.current;
    const canvasEl = canvasRef.current;
    if (!videoEl || !canvasEl) {
      setCameraStatus('error');
      setCameraError('DOMError: Scanner video/canvas element is not mounted.');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setCameraError('NotSupportedError: navigator.mediaDevices.getUserMedia is unavailable (requires HTTPS).');
      return;
    }

    const targetDeviceId = deviceIdOverride !== undefined ? deviceIdOverride : selectedDeviceId;

    // Ensure muted/autoplay/playsInline properties are set synchronously on the DOM element
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.autoplay = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: targetDeviceId
          ? { deviceId: { exact: targetDeviceId } }
          : { facingMode: 'environment' },
        audio: false,
      });

      if (!mountedRef.current) {
        stopMediaStream(stream);
        return;
      }

      streamRef.current = stream;
      videoEl.muted = true;
      videoEl.srcObject = stream;

      try {
        await videoEl.play();
      } catch (playErr) {
        console.warn('Video play() autoplay warning (stream remains attached):', playErr);
      }

      if (!mountedRef.current) {
        cleanupActiveStream();
        return;
      }

      setCameraStatus('active');
      syncVideoDimensions();

      // Check torch capability and label on active video track
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        if (videoTrack.label) {
          setActiveCameraLabel(videoTrack.label);
        }
        try {
          const caps = videoTrack.getCapabilities?.() as { torch?: boolean } | undefined;
          if (caps && caps.torch) {
            setTorchSupported(true);
          }
        } catch {
          // Torch optional
        }
      }

      // Populate Camera Selector Dropdown after permission is granted
      try {
        const availableCameras = await enumerateVideoCameras();
        if (mountedRef.current && availableCameras.length > 0) {
          setCameras(availableCameras);
          const runningDeviceId =
            targetDeviceId || videoTrack?.getSettings?.()?.deviceId || availableCameras[0].deviceId;
          const matchedCamera = availableCameras.find((c) => c.deviceId === runningDeviceId);
          if (matchedCamera) {
            setSelectedDeviceId(matchedCamera.deviceId);
            setActiveCameraLabel((prev) => prev || matchedCamera.label);
          }
        }
      } catch {
        // Optional device enumeration
      }

      // Start requestAnimationFrame canvas rendering + continuous barcode decoding
      const decodeHandle = await startCanvasVideoScanner(
        videoEl,
        canvasEl,
        (code) => {
          if (!mountedRef.current) return;
          const now = Date.now();
          if (lastScanRef.current.code === code && now - lastScanRef.current.time < 1200) {
            return;
          }
          lastScanRef.current = { code, time: now };
          handleBarcodeDetected(code, true);
        },
        (w, h) => {
          if (mountedRef.current) {
            setVideoDimensions({ width: w, height: h });
          }
        }
      );

      if (!mountedRef.current) {
        decodeHandle.stop();
        cleanupActiveStream();
        return;
      }

      decoderRef.current = decodeHandle;
      setDecoderEngine(decodeHandle.engine);
    } catch (err) {
      console.error('Direct video camera start failed:', err);
      cleanupActiveStream();
      if (!mountedRef.current) return;

      if (targetDeviceId && deviceIdOverride === undefined) {
        setSelectedDeviceId('');
        try {
          localStorage.removeItem(PREFERRED_CAMERA_STORAGE_KEY);
        } catch {
          // Ignore
        }
      }

      setCameraStatus('error');
      setCameraError(formatCameraError(err));
    }
  };

  const handleStartCamera = () => {
    unlockScannerAudio();
    void startCameraStream();
  };

  const handleCameraSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    unlockScannerAudio();
    const newDeviceId = e.target.value;
    setSelectedDeviceId(newDeviceId);
    try {
      if (newDeviceId) {
        localStorage.setItem(PREFERRED_CAMERA_STORAGE_KEY, newDeviceId);
      } else {
        localStorage.removeItem(PREFERRED_CAMERA_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
    void startCameraStream(newDeviceId);
  };

  const handleRefreshCameras = async () => {
    try {
      const availableCameras = await enumerateVideoCameras();
      setCameras(availableCameras);
    } catch {
      // Ignore
    }
  };

  const handleToggleTorch = async () => {
    const videoTrack = streamRef.current?.getVideoTracks()?.[0];
    if (!videoTrack || !torchSupported) return;
    try {
      const next = !torchOn;
      await videoTrack.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if device refuses torch
    }
  };

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    unlockScannerAudio();
    const cleaned = manualInput.trim();
    if (!cleaned) return;
    handleBarcodeDetected(cleaned, false);
  };

  const handleClearResult = () => {
    setScannedCode(null);
    setManualInput('');
    setScanFlash(null);
    setShowActionModal(false);
    setModalMode('choose');
  };

  const handleScanAnother = () => {
    unlockScannerAudio();
    setShowActionModal(false);
    setModalMode('choose');
    setScannedCode(null);
    setManualInput('');
    setScanFlash(null);
    void startCameraStream();
  };

  const openQuickModalMode = (nextMode: 'in' | 'out') => {
    setModalMode(nextMode);
    setModalError('');
    setModalNoteError(false);
    setModalNotes('');
    setRecentUnits(getRecentBusUnits());
    if (nextMode === 'out' && matchedItem) {
      setModalQty(
        matchedItem.currentStocks >= 1
          ? '1'
          : matchedItem.currentStocks > 0
          ? String(matchedItem.currentStocks)
          : ''
      );
    } else {
      setModalQty('1');
    }
  };

  const handleQuickModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchedItem || (modalMode !== 'in' && modalMode !== 'out')) return;

    setModalError('');
    setModalNoteError(false);

    const qty = roundQty(Number(modalQty));
    if (!Number.isFinite(qty) || qty <= 0) {
      setModalError('Please enter a valid quantity greater than 0.');
      return;
    }

    if (modalMode === 'out' && qty > matchedItem.currentStocks) {
      setModalError(
        `Insufficient stock! Available: ${formatQty(matchedItem.currentStocks)} ${matchedItem.unit}.`
      );
      return;
    }

    const cleanedNotes = modalNotes.trim();
    if (modalMode === 'out' && !cleanedNotes) {
      setModalNoteError(true);
      setModalError('Please enter or tap the Bus Unit / Note (e.g., Bus L2021) before confirming.');
      modalNotesRef.current?.focus();
      return;
    }

    setIsModalSubmitting(true);
    try {
      if (modalMode === 'in') {
        await onQuickStockIn({
          partId: matchedItem.partId,
          quantity: qty,
          date: getTodayMMDDYYYY(),
          notes: cleanedNotes,
        });
        setModalSuccessText(
          `Stock IN recorded: +${formatQty(qty)} ${matchedItem.unit} (${matchedItem.parts}).`
        );
      } else {
        await onQuickStockOut({
          partId: matchedItem.partId,
          quantity: qty,
          date: getTodayMMDDYYYY(),
          notes: cleanedNotes,
        });
        setRecentUnits(saveRecentBusUnit(cleanedNotes));
        setModalSuccessText(
          `Stock OUT recorded: -${formatQty(qty)} ${matchedItem.unit} for "${cleanedNotes}".`
        );
      }
      setModalMode('done');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setIsModalSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Barcode &amp; QR Scanner
          </h2>
          <p className="text-sm text-zinc-400 mt-0.5">
            {cameraStatus === 'active' && decoderEngine
              ? `Live preview active (${decoderEngine === 'native' ? 'BarcodeDetector' : 'ZXing'}) · Matches PartID, Serial, or Barcode`
              : 'Works 100% offline. Matches PartID (SKU), Serial, or Barcode.'}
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
        {/* Left: Camera Selector + Direct HTML5 Video Box + Manual Input */}
        <div className="lg:col-span-7 space-y-4">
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
                value={selectedDeviceId}
                onChange={handleCameraSelectChange}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm font-medium focus:outline-none focus:border-[#3B82F6]"
              >
                {cameras.map((cam, idx) => (
                  <option key={cam.deviceId} value={cam.deviceId}>
                    {`Camera ${idx}: ${cam.label}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Instant Red Not Found Alert Banner (visible immediately above camera without scrolling) */}
          {scannedCode && !matchedItem && (
            <div
              role="alert"
              className="rounded-2xl bg-red-500/15 border-2 border-[#EF4444] p-4 space-y-3 shadow-lg shadow-red-500/10"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#EF4444] text-white flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-red-400">
                      Barcode Not Found
                    </div>
                    <div className="font-mono text-base font-bold text-white break-all mt-0.5">
                      {scannedCode}
                    </div>
                    <p className="text-xs text-red-200/90 mt-0.5">
                      No matching PartID, Serial, or Barcode exists in your inventory.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearResult}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-red-300 hover:text-white hover:bg-red-500/20 shrink-0"
                  aria-label="Dismiss not found alert"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => onAddNewWithCode(scannedCode)}
                  className="flex-1 min-h-[50px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-500 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <PackagePlus className="w-5 h-5" />
                  + Add as New Part
                </button>
                <button
                  type="button"
                  onClick={handleScanAnother}
                  className="min-h-[50px] px-4 rounded-xl bg-[#1E1E1E] hover:bg-[#262626] border border-[#2E2E2E] text-zinc-100 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  Scan Again
                </button>
              </div>
            </div>
          )}

          <div>
            {/* Hidden-size active <video> kept in DOM so mobile browsers keep decoding frames */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={syncVideoDimensions}
              onPlaying={syncVideoDimensions}
              onResize={syncVideoDimensions}
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                width: '1px',
                height: '1px',
                opacity: 0.01,
                pointerEvents: 'none',
              }}
            />

            <div
              className={`relative w-full h-[320px] rounded-xl overflow-hidden transition-all ${
                scanFlash === 'success'
                  ? 'border-4 border-[#22c55e] shadow-[0_0_28px_rgba(34,197,94,0.45)]'
                  : scanFlash === 'error'
                  ? 'border-4 border-[#EF4444] shadow-[0_0_28px_rgba(239,68,68,0.4)]'
                  : 'border border-[#2E2E2E]'
              }`}
              style={{ backgroundColor: 'transparent' }}
            >
              <canvas
                ref={canvasRef}
                onClick={() => {
                  if (videoRef.current?.paused) {
                    videoRef.current.muted = true;
                    videoRef.current.play().catch(() => {});
                  }
                }}
                style={{
                  width: '100%',
                  height: '320px',
                  objectFit: 'cover',
                  display: 'block',
                  borderRadius: '12px',
                  position: 'relative',
                  zIndex: 1,
                }}
              />

              {(cameraStatus === 'active' || cameraStatus === 'paused') && (
                <div
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  style={{
                    backgroundColor: 'transparent',
                    pointerEvents: 'none',
                    zIndex: 2,
                  }}
                >
                  {scanFlash === 'success' && (
                    <div className="absolute top-3 px-4 py-1.5 rounded-lg bg-[#22c55e] text-black font-display font-extrabold text-sm tracking-wide shadow-lg inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      SCANNED!
                    </div>
                  )}
                  {scanFlash === 'error' && (
                    <div className="absolute top-3 px-4 py-1.5 rounded-lg bg-[#EF4444] text-white font-display font-extrabold text-sm tracking-wide shadow-lg inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      NOT FOUND
                    </div>
                  )}
                  <div
                    className={`w-[75%] h-[35%] rounded-xl transition-colors ${
                      scanFlash === 'success'
                        ? 'border-4 border-[#22c55e]'
                        : scanFlash === 'error'
                        ? 'border-4 border-[#EF4444]'
                        : 'border-2 border-[#3B82F6]'
                    }`}
                    style={{ backgroundColor: 'transparent' }}
                  />
                </div>
              )}

              {cameraStatus === 'paused' && !showActionModal && (
                <div
                  className="absolute bottom-3 inset-x-3 flex items-center justify-center"
                  style={{ zIndex: 3 }}
                >
                  <button
                    type="button"
                    onClick={handleScanAnother}
                    className="min-h-[48px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white font-bold text-sm inline-flex items-center gap-2 shadow-xl transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    Tap to Scan Next
                  </button>
                </div>
              )}

              {cameraStatus === 'idle' && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#1E1E1E] p-6 text-center"
                  style={{ zIndex: 3 }}
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#121212] border border-[#2E2E2E] flex items-center justify-center">
                    <Camera className="w-7 h-7 text-[#3B82F6]" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-base font-display font-bold text-white">
                      Camera Ready
                    </p>
                    <p className="text-xs text-zinc-400 max-w-xs">
                      Tap below to scan EAN-13, EAN-8, UPC, CODE-128, CODE-39, or QR codes.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartCamera}
                    className="min-h-[56px] px-7 rounded-2xl bg-[#3B82F6] hover:bg-blue-600 active:scale-[0.98] text-white text-base font-bold inline-flex items-center justify-center gap-2.5 shadow-lg shadow-blue-500/25 transition-all"
                  >
                    <Camera className="w-5 h-5" />
                    Tap to Start Camera
                  </button>
                </div>
              )}

              {cameraStatus === 'starting' && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1E1E1E]/95 p-6 text-center"
                  style={{ zIndex: 3 }}
                >
                  <Camera className="w-10 h-10 text-[#3B82F6] animate-pulse" />
                  <p className="text-sm font-medium text-zinc-200">
                    Starting camera stream...
                  </p>
                </div>
              )}

              {cameraStatus === 'error' && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#1E1E1E] p-6 text-center"
                  style={{ zIndex: 3 }}
                >
                  <Camera className="w-10 h-10 text-red-500" />
                  <div className="max-w-md rounded-xl bg-red-500/10 border border-red-500/40 px-4 py-3">
                    <p className="text-sm font-mono font-semibold text-red-500 break-words">
                      {cameraError}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartCamera}
                    className="min-h-[54px] px-6 rounded-2xl bg-[#3B82F6] hover:bg-blue-600 active:scale-[0.98] text-white text-base font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Tap to Start Camera
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2 px-1 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-zinc-400">
              <span>
                Video: {videoDimensions.width} x {videoDimensions.height}
              </span>
              <span className="truncate max-w-full">
                Camera:{' '}
                {activeCameraLabel ||
                  (cameraStatus === 'active'
                    ? 'Default Camera'
                    : cameraStatus === 'paused'
                    ? 'Paused'
                    : 'Idle')}
              </span>
            </div>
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
                Tap "Tap to Start Camera" to scan any barcode or QR label, or enter a PartID / Serial manually to jump directly to Stock IN or Stock OUT.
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
                className="w-full min-h-[52px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-500 text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors"
              >
                <PackagePlus className="w-5 h-5" />
                + Add as New Part
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Centered Instant Action Popup Modal when Barcode Matches */}
      {showActionModal && matchedItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Scanned Part Actions"
        >
          <div
            className={`w-full max-w-md rounded-2xl bg-[#1E1E1E] border-2 p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto ${
              modalMode === 'out'
                ? 'border-[#EF4444]'
                : 'border-[#22c55e]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {(modalMode === 'in' || modalMode === 'out') && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalMode('choose');
                        setModalError('');
                        setModalNoteError(false);
                      }}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#262626] hover:bg-[#303030] text-zinc-200 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>
                  )}
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-extrabold tracking-wide ${
                      modalMode === 'out'
                        ? 'bg-[#EF4444] text-white'
                        : 'bg-[#22c55e] text-black'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {modalMode === 'out'
                      ? 'QUICK STOCK OUT'
                      : modalMode === 'in'
                      ? 'QUICK STOCK IN'
                      : `SCANNED! · ${scannedCode}`}
                  </div>
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-tight break-words">
                  {matchedItem.parts}
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
                  <span className="font-mono font-semibold text-zinc-200">
                    {matchedItem.partId}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-zinc-300">{matchedItem.serial}</span>
                  <span aria-hidden="true">·</span>
                  <span>{matchedItem.category}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowActionModal(false);
                  setModalMode('choose');
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#262626] text-zinc-300 hover:text-white shrink-0"
                aria-label="Close popup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#121212] border border-[#2E2E2E] p-3.5 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-zinc-400">Current Stock</div>
                <div
                  className={`font-mono tabular-nums text-2xl sm:text-3xl font-extrabold mt-0.5 ${
                    matchedItem.currentStocks <= matchedItem.minStockAlert
                      ? 'text-[#F97316]'
                      : 'text-[#22c55e]'
                  }`}
                >
                  {formatQty(matchedItem.currentStocks)}{' '}
                  <span className="text-sm font-normal text-zinc-400">{matchedItem.unit}</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-zinc-500">Min Alert</div>
                <div className="font-mono tabular-nums text-base font-bold text-zinc-300 mt-0.5">
                  {formatQty(matchedItem.minStockAlert)} {matchedItem.unit}
                </div>
              </div>
            </div>

            {modalMode === 'choose' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => openQuickModalMode('in')}
                    className="min-h-[60px] px-4 rounded-xl bg-[#22C55E] hover:bg-green-500 active:scale-[0.98] text-black font-display font-extrabold text-lg inline-flex items-center justify-center gap-2 transition-all shadow-lg shadow-green-500/20"
                  >
                    <ArrowDownLeft className="w-6 h-6" />
                    Stock IN
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuickModalMode('out')}
                    className="min-h-[60px] px-4 rounded-xl bg-[#EF4444] hover:bg-red-500 active:scale-[0.98] text-white font-display font-extrabold text-lg inline-flex items-center justify-center gap-2 transition-all shadow-lg shadow-red-500/20"
                  >
                    <ArrowUpRight className="w-6 h-6" />
                    Stock OUT
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionModal(false);
                      onViewProduct(matchedItem);
                    }}
                    className="min-h-[48px] px-3 rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Eye className="w-4 h-4" />
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={handleScanAnother}
                    className="min-h-[48px] px-3 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Scan Next
                  </button>
                </div>
              </>
            )}

            {(modalMode === 'in' || modalMode === 'out') && (
              <form onSubmit={handleQuickModalSubmit} className="space-y-4">
                {modalError && (
                  <div className="p-3 rounded-xl bg-[#EF4444]/15 border border-[#EF4444]/50 text-[#EF4444] text-xs font-semibold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{modalError}</span>
                  </div>
                )}

                {/* Quantity + Presets */}
                <div className="space-y-2">
                  <label htmlFor="modal-quick-qty" className="block text-xs font-medium text-zinc-400">
                    Quantity {modalMode === 'in' ? 'Received' : 'Released'} ({matchedItem.unit}) *
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="modal-quick-qty"
                      type="number"
                      step="any"
                      min="0.0001"
                      inputMode="decimal"
                      required
                      value={modalQty}
                      onChange={(e) => {
                        setModalQty(e.target.value);
                        setModalError('');
                      }}
                      placeholder="0"
                      className="flex-1 min-h-[50px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] font-mono tabular-nums text-xl font-bold text-white focus:outline-none focus:border-[#3B82F6]"
                    />
                    <div className="grid grid-cols-3 gap-1.5 shrink-0">
                      {(modalMode === 'in' ? [1, 5, 10] : [0.5, 1, 2]).map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          onClick={() => {
                            const next = roundQty((Number(modalQty) || 0) + inc);
                            setModalQty(String(next));
                            setModalError('');
                          }}
                          className="min-h-[50px] px-2.5 rounded-xl bg-[#262626] hover:bg-[#303030] border border-[#2E2E2E] font-mono text-xs font-bold text-white"
                        >
                          +{inc}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Note / Used For (Required on OUT, Optional on IN) */}
                <div className="space-y-2">
                  <label
                    htmlFor="modal-quick-notes"
                    className={`block text-xs font-medium ${
                      modalNoteError ? 'text-[#EF4444] font-semibold' : 'text-zinc-400'
                    }`}
                  >
                    {modalMode === 'out'
                      ? 'Note / Used For (Required) *'
                      : 'Notes (Optional — Supplier / DR #)'}
                  </label>

                  {modalMode === 'out' && recentUnits.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-zinc-400">
                        1-Tap Recent Bus Units:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {recentUnits.map((unit) => {
                          const isSelected =
                            modalNotes.trim().toLowerCase() === unit.toLowerCase();
                          return (
                            <button
                              key={unit}
                              type="button"
                              onClick={() => {
                                setModalNotes(unit);
                                setModalNoteError(false);
                                if (modalError.includes('Bus Unit / Note')) {
                                  setModalError('');
                                }
                              }}
                              className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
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
                    ref={modalNotesRef}
                    id="modal-quick-notes"
                    type="text"
                    value={modalNotes}
                    onChange={(e) => {
                      setModalNotes(e.target.value);
                      if (modalNoteError) {
                        setModalNoteError(false);
                      }
                      if (modalError.includes('Bus Unit / Note')) {
                        setModalError('');
                      }
                    }}
                    placeholder={
                      modalMode === 'out'
                        ? 'e.g. Bus L2021, Bus 79088, Shop Use'
                        : 'e.g. Supplier / DR Number (optional)'
                    }
                    aria-invalid={modalNoteError}
                    className={`w-full min-h-[48px] px-3.5 rounded-xl bg-[#121212] border text-white placeholder:text-zinc-500 text-sm focus:outline-none transition-colors ${
                      modalNoteError
                        ? 'border-2 border-[#EF4444] bg-red-500/10 ring-2 ring-[#EF4444]/25 focus:border-[#EF4444]'
                        : 'border-[#2E2E2E] focus:border-[#3B82F6]'
                    }`}
                  />

                  {modalNoteError && modalMode === 'out' && (
                    <p className="text-xs font-semibold text-[#EF4444]">
                      Please enter or tap the Bus Unit / Note (e.g., Bus L2021) before confirming.
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isModalSubmitting}
                  className={`w-full min-h-[56px] px-4 rounded-xl font-display font-extrabold text-base inline-flex items-center justify-center gap-2 transition-all disabled:opacity-40 ${
                    modalMode === 'in'
                      ? 'bg-[#22C55E] hover:bg-green-500 text-black'
                      : 'bg-[#EF4444] hover:bg-red-500 text-white'
                  }`}
                >
                  {modalMode === 'in' ? (
                    <ArrowDownLeft className="w-5 h-5" />
                  ) : (
                    <ArrowUpRight className="w-5 h-5" />
                  )}
                  {isModalSubmitting
                    ? 'Recording...'
                    : modalMode === 'in'
                    ? 'Confirm Stock IN'
                    : 'Confirm Stock OUT'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowActionModal(false);
                    if (modalMode === 'in') {
                      onGoStockIn(matchedItem.partId);
                    } else {
                      onGoStockOut(matchedItem.partId);
                    }
                  }}
                  className="w-full py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 underline text-center"
                >
                  Need a custom date? Open Full {modalMode === 'in' ? 'Stock IN' : 'Stock OUT'} screen
                </button>
              </form>
            )}

            {modalMode === 'done' && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 text-[#22C55E] text-sm font-semibold flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{modalSuccessText}</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionModal(false);
                      setModalMode('choose');
                    }}
                    className="min-h-[50px] px-3 rounded-xl bg-[#262626] hover:bg-[#303030] text-zinc-200 text-sm font-semibold transition-colors"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={handleScanAnother}
                    className="min-h-[50px] px-3 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Scan Next Part
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
