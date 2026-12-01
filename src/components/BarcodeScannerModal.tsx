import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Flashlight, Keyboard, RefreshCw, X } from 'lucide-react';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  title?: string;
  subtitle?: string;
  onDetected: (code: string) => void;
  onClose: () => void;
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

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  title = 'Scan Barcode or QR Code',
  subtitle = 'Point rear camera at SKU, Serial, or Barcode label',
  onDetected,
  onClose,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [manualCode, setManualCode] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    handledRef.current = false;
    setCameraStatus('starting');
    setErrorMessage('');
    setTorchSupported(false);
    setTorchOn(false);

    let mounted = true;
    const elementId = 'modal-reader';

    const startScanner = async () => {
      // Wait for DOM element
      await new Promise((r) => setTimeout(r, 80));
      if (!mounted) return;

      try {
        const scanner = new Html5Qrcode(elementId, {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: { width: 250, height: 160 },
            aspectRatio: 1.333,
          },
          (decodedText) => {
            if (handledRef.current) return;
            handledRef.current = true;
            const trimmed = decodedText.trim();
            scanner
              .stop()
              .catch(() => {})
              .finally(() => {
                onDetected(trimmed);
              });
          },
          () => {
            // Ignore per-frame decode misses
          }
        );

        if (!mounted) {
          await scanner.stop().catch(() => {});
          return;
        }

        setCameraStatus('active');
        try {
          const track = scanner.getRunningTrackCapabilities?.() as
            | { torch?: boolean }
            | undefined;
          if (track && track.torch) {
            setTorchSupported(true);
          }
        } catch {
          // Torch capability check optional
        }
      } catch (err) {
        if (!mounted) return;
        setCameraStatus('error');
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setErrorMessage(
            'Camera permission was denied. Enable camera access in browser settings or enter the code manually below.'
          );
        } else {
          setErrorMessage(
            'Rear camera unavailable on this device. Use manual code entry below.'
          );
        }
      }
    };

    startScanner();

    return () => {
      mounted = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        instance
          .stop()
          .then(() => instance.clear())
          .catch(() => {});
      }
    };
  }, [isOpen, retrySeed, onDetected]);

  const toggleTorch = async () => {
    if (!scannerRef.current || !torchSupported) return;
    try {
      const next = !torchOn;
      await scannerRef.current.applyVideoConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if device refuses torch toggle
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetected(cleaned);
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

        {/* Camera Viewport */}
        <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#121212] border border-[#2E2E2E] flex items-center justify-center">
          <div id="modal-reader" className="w-full h-full" />

          {cameraStatus === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121212]/90 text-zinc-300 p-4 text-center">
              <Camera className="w-8 h-8 text-[#3B82F6] animate-pulse" />
              <p className="text-sm font-medium">Requesting rear camera...</p>
            </div>
          )}

          {cameraStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121212] text-zinc-300 p-5 text-center">
              <Camera className="w-9 h-9 text-zinc-500" />
              <p className="text-sm text-zinc-300 max-w-xs">{errorMessage}</p>
              <button
                type="button"
                onClick={() => setRetrySeed((s) => s + 1)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#262626] hover:bg-[#303030] text-sm font-medium text-white inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Retry Camera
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
