import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Flashlight, Keyboard, RefreshCw, SwitchCamera, X } from 'lucide-react';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  title?: string;
  subtitle?: string;
  onDetected: (code: string) => void;
  onClose: () => void;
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
      // Ignore
    }
  }
  stopMediaTracksInElement(elementId);
}

async function listCamerasAfterPermission(): Promise<CameraOption[]> {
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

  const cams = await Html5Qrcode.getCameras();
  return cams.map((c, index) => ({
    id: c.id,
    label: c.label?.trim() || `Camera ${index}`,
  }));
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  title = 'Scan Barcode or QR Code',
  subtitle = 'Point camera at SKU, Serial, or Barcode label',
  onDetected,
  onClose,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const mountedRef = useRef(false);
  const handledRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>(() => {
    try {
      return localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [manualCode, setManualCode] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      const instance = scannerRef.current;
      scannerRef.current = null;
      void releaseScanner(instance, 'modal-reader');
      setCameraStatus('idle');
      setErrorMessage('');
      setTorchSupported(false);
      setTorchOn(false);
      return;
    }

    mountedRef.current = true;
    handledRef.current = false;

    return () => {
      mountedRef.current = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      void releaseScanner(instance, 'modal-reader');
    };
  }, [isOpen]);

  const startWithTarget = async (cameraIdOverride?: string) => {
    if (cameraStatus === 'starting') return;

    handledRef.current = false;
    setCameraStatus('starting');
    setErrorMessage('');
    setTorchSupported(false);
    setTorchOn(false);

    if (scannerRef.current) {
      const prev = scannerRef.current;
      scannerRef.current = null;
      await releaseScanner(prev, 'modal-reader');
      await new Promise((r) => setTimeout(r, 150));
    } else {
      stopMediaTracksInElement('modal-reader');
    }

    if (!mountedRef.current) return;

    if (!document.getElementById('modal-reader')) {
      setCameraStatus('error');
      setErrorMessage('DOMError: <div id="modal-reader"> container not mounted.');
      return;
    }

    const targetCameraId = cameraIdOverride ?? selectedCameraId;
    const cameraIdOrConfig: string | MediaTrackConstraints = targetCameraId
      ? targetCameraId
      : { facingMode: 'environment' };

    let html5QrCode: Html5Qrcode | null = null;

    try {
      html5QrCode = new Html5Qrcode('modal-reader', {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      scannerRef.current = html5QrCode;

      await html5QrCode.start(
        cameraIdOrConfig,
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
        },
        (decodedText) => {
          if (handledRef.current) return;
          handledRef.current = true;
          const trimmed = decodedText.trim();
          releaseScanner(html5QrCode, 'modal-reader').finally(() => {
            if (scannerRef.current === html5QrCode) {
              scannerRef.current = null;
            }
            onDetectedRef.current(trimmed);
          });
        },
        () => {
          // Per-frame miss
        }
      );

      if (!mountedRef.current) {
        await releaseScanner(html5QrCode, 'modal-reader');
        if (scannerRef.current === html5QrCode) {
          scannerRef.current = null;
        }
        return;
      }

      setCameraStatus('active');
      try {
        const track = html5QrCode.getRunningTrackCapabilities?.() as
          | { torch?: boolean }
          | undefined;
        if (track && track.torch) {
          setTorchSupported(true);
        }
      } catch {
        // Torch optional
      }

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
        // Camera list optional
      }
    } catch (err) {
      console.error('Modal camera start failed:', err);
      await releaseScanner(html5QrCode, 'modal-reader');
      if (scannerRef.current === html5QrCode) {
        scannerRef.current = null;
      }
      if (!mountedRef.current) return;

      if (targetCameraId && !cameraIdOverride) {
        setSelectedCameraId('');
        try {
          localStorage.removeItem(PREFERRED_CAMERA_STORAGE_KEY);
        } catch {
          // Ignore
        }
      }

      setCameraStatus('error');
      setErrorMessage(formatExactError(err));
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
      // Ignore
    }
    void startWithTarget(newCameraId);
  };

  const toggleTorch = async () => {
    if (!scannerRef.current || !torchSupported) return;
    try {
      const next = !torchOn;
      await scannerRef.current.applyVideoConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetectedRef.current(cleaned);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#1E1E1E] border border-[#2E2E2E] p-5 pb-safe shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold text-white truncate">{title}</h3>
            <p className="text-sm text-zinc-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#262626] text-zinc-300 hover:text-white hover:bg-[#303030] transition-colors shrink-0"
            aria-label="Close scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera Selector Dropdown (shown after permission / cameras discovered) */}
        {cameras.length > 0 && (
          <div className="mb-3 space-y-1.5">
            <label
              htmlFor="modal-camera-select"
              className="flex items-center gap-2 text-xs font-medium text-zinc-400"
            >
              <SwitchCamera className="w-4 h-4 text-[#3B82F6]" />
              Switch Camera Lens ({cameras.length} detected)
            </label>
            <select
              id="modal-camera-select"
              value={selectedCameraId}
              onChange={handleCameraSelectChange}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm font-medium focus:outline-none focus:border-[#3B82F6]"
            >
              {cameras.map((cam, idx) => (
                <option key={cam.id} value={cam.id}>
                  {`Camera ${idx}: ${cam.label}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Camera Viewport */}
        <div className="relative w-full min-h-[300px] rounded-xl overflow-hidden bg-[#121212] border border-[#2E2E2E]">
          <div id="modal-reader" className="w-full min-h-[300px]" />

          {cameraStatus === 'idle' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#121212] text-zinc-300 p-5 text-center">
              <Camera className="w-9 h-9 text-[#3B82F6]" />
              <p className="text-xs text-zinc-400 max-w-xs">
                Tap Start Camera to activate the barcode &amp; QR scanner.
              </p>
              <button
                type="button"
                onClick={handleStartCamera}
                className="min-h-[48px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-sm font-bold text-white inline-flex items-center gap-2 transition-colors"
              >
                <Camera className="w-4 h-4" />
                Start Camera
              </button>
            </div>
          )}

          {cameraStatus === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121212]/90 text-zinc-300 p-4 text-center">
              <Camera className="w-8 h-8 text-[#3B82F6] animate-pulse" />
              <p className="text-sm font-medium">Starting camera...</p>
            </div>
          )}

          {cameraStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121212] text-zinc-300 p-5 text-center">
              <Camera className="w-9 h-9 text-red-500" />
              <div className="max-w-sm rounded-xl bg-red-500/10 border border-red-500/40 px-3.5 py-2.5">
                <p className="text-xs font-mono font-semibold text-red-500 break-words">
                  {errorMessage}
                </p>
              </div>
              <button
                type="button"
                onClick={handleStartCamera}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#3B82F6] hover:bg-blue-600 text-sm font-bold text-white inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Start Camera
              </button>
            </div>
          )}

          {cameraStatus === 'active' && torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              className={`absolute top-3 right-3 min-h-[44px] min-w-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                torchOn
                  ? 'bg-[#F97316] text-white'
                  : 'bg-black/70 text-zinc-200 border border-white/15'
              }`}
            >
              <Flashlight className="w-4 h-4" />
              {torchOn ? 'Light On' : 'Light'}
            </button>
          )}
        </div>

        {/* Manual Entry Fallback */}
        <form onSubmit={handleManualSubmit} className="mt-4 pt-4 border-t border-[#2E2E2E]">
          <label
            htmlFor="modal-manual-code"
            className="flex items-center gap-2 text-xs font-medium text-zinc-400 mb-2"
          >
            <Keyboard className="w-4 h-4" />
            Manual PartID, Serial, or Barcode Entry
          </label>
          <div className="flex gap-2">
            <input
              id="modal-manual-code"
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="e.g. SKU-1000, PartID-001, or Barcode"
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white placeholder:text-zinc-500 font-mono text-sm focus:outline-none focus:border-[#3B82F6]"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="min-h-[48px] px-5 rounded-xl bg-[#3B82F6] hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Use Code
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
