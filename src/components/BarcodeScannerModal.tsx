import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  Keyboard,
  RefreshCw,
  SwitchCamera,
  X,
} from 'lucide-react';
import {
  CameraDeviceOption,
  ContinuousDecodeHandle,
  enumerateVideoCameras,
  formatCameraError,
  startCanvasVideoScanner,
  stopMediaStream,
} from '../utils/barcodeScanner';
import { playSuccessBeep, unlockScannerAudio } from '../utils/scannerFeedback';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  title?: string;
  subtitle?: string;
  onDetected: (code: string) => void;
  onClose: () => void;
}

const PREFERRED_CAMERA_STORAGE_KEY = 'abliner_preferred_camera_id';

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  title = 'Scan Barcode or QR Code',
  subtitle = 'Point camera at SKU, Serial, or Barcode label',
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decoderRef = useRef<ContinuousDecodeHandle | null>(null);
  const mountedRef = useRef(false);
  const handledRef = useRef(false);
  const detectTimerRef = useRef<number | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [scanSuccessFlash, setScanSuccessFlash] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [cameras, setCameras] = useState<CameraDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => {
    try {
      return localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [manualCode, setManualCode] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [activeCameraLabel, setActiveCameraLabel] = useState<string>('');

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
    if (!isOpen) {
      if (detectTimerRef.current !== null) {
        window.clearTimeout(detectTimerRef.current);
        detectTimerRef.current = null;
      }
      cleanupActiveStream(true);
      setCameraStatus('idle');
      setScanSuccessFlash(false);
      setErrorMessage('');
      setTorchSupported(false);
      setTorchOn(false);
      setVideoDimensions({ width: 0, height: 0 });
      setActiveCameraLabel('');
      return;
    }

    mountedRef.current = true;
    handledRef.current = false;
    setScanSuccessFlash(false);

    return () => {
      mountedRef.current = false;
      if (detectTimerRef.current !== null) {
        window.clearTimeout(detectTimerRef.current);
        detectTimerRef.current = null;
      }
      cleanupActiveStream(true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || cameraStatus !== 'active') return;
    syncVideoDimensions();
    const timer = window.setInterval(syncVideoDimensions, 400);
    return () => window.clearInterval(timer);
  }, [isOpen, cameraStatus]);

  const startCameraStream = async (deviceIdOverride?: string) => {
    if (cameraStatus === 'starting') return;

    handledRef.current = false;
    setScanSuccessFlash(false);
    setCameraStatus('starting');
    setErrorMessage('');
    setTorchSupported(false);
    setTorchOn(false);

    // Stop any previous stream tracks synchronously so the user gesture is preserved
    cleanupActiveStream(true);

    if (!mountedRef.current) return;

    const videoEl = videoRef.current;
    const canvasEl = canvasRef.current;
    if (!videoEl || !canvasEl) {
      setCameraStatus('error');
      setErrorMessage('DOMError: Scanner video/canvas element is not mounted.');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setErrorMessage('NotSupportedError: navigator.mediaDevices.getUserMedia is unavailable (requires HTTPS).');
      return;
    }

    const targetDeviceId = deviceIdOverride !== undefined ? deviceIdOverride : selectedDeviceId;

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
        console.warn('Modal video play() autoplay warning (stream remains attached):', playErr);
      }

      if (!mountedRef.current) {
        cleanupActiveStream();
        return;
      }

      setCameraStatus('active');
      syncVideoDimensions();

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
        // Optional enumeration
      }

      const decodeHandle = await startCanvasVideoScanner(
        videoEl,
        canvasEl,
        (code) => {
          if (!mountedRef.current || handledRef.current) return;
          handledRef.current = true;
          cleanupActiveStream(false);
          playSuccessBeep();
          setScanSuccessFlash(true);
          detectTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) {
              onDetectedRef.current(code);
            }
          }, 260);
        },
        (w, h) => {
          if (mountedRef.current) {
            setVideoDimensions({ width: w, height: h });
          }
        }
      );

      if (!mountedRef.current || handledRef.current) {
        decodeHandle.stop();
        cleanupActiveStream();
        return;
      }

      decoderRef.current = decodeHandle;
    } catch (err) {
      console.error('Modal direct video camera start failed:', err);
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
      setErrorMessage(formatCameraError(err));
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

  const toggleTorch = async () => {
    const videoTrack = streamRef.current?.getVideoTracks()?.[0];
    if (!videoTrack || !torchSupported) return;
    try {
      const next = !torchOn;
      await videoTrack.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockScannerAudio();
    const cleaned = manualCode.trim().toUpperCase();
    if (!cleaned) return;
    playSuccessBeep();
    cleanupActiveStream();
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
            onClick={() => {
              cleanupActiveStream();
              onClose();
            }}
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
              value={selectedDeviceId}
              onChange={handleCameraSelectChange}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#121212] border border-[#2E2E2E] text-white text-sm font-medium focus:outline-none focus:border-[#3B82F6]"
            >
              {cameras.map((cam, idx) => (
                <option key={cam.deviceId} value={cam.deviceId}>
                  {`Camera ${idx}: ${cam.label}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Direct HTML5 Canvas Viewport fed by 1px active <video> */}
        <div>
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
              scanSuccessFlash
                ? 'border-4 border-[#22c55e] shadow-[0_0_28px_rgba(34,197,94,0.45)]'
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

            {cameraStatus === 'active' && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
                style={{
                  backgroundColor: 'transparent',
                  pointerEvents: 'none',
                  zIndex: 2,
                }}
              >
                {scanSuccessFlash && (
                  <div className="absolute top-3 px-4 py-1.5 rounded-lg bg-[#22c55e] text-black font-display font-extrabold text-sm tracking-wide shadow-lg inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    SCANNED!
                  </div>
                )}
                <div
                  className={`w-[75%] h-[35%] rounded-xl transition-colors ${
                    scanSuccessFlash ? 'border-4 border-[#22c55e]' : 'border-2 border-[#3B82F6]'
                  }`}
                  style={{ backgroundColor: 'transparent' }}
                />
              </div>
            )}

            {cameraStatus === 'idle' && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#121212] text-zinc-300 p-5 text-center"
                style={{ zIndex: 3 }}
              >
                <Camera className="w-10 h-10 text-[#3B82F6]" />
                <p className="text-xs text-zinc-400 max-w-xs">
                  Tap below to activate the barcode &amp; QR camera scanner.
                </p>
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="min-h-[56px] px-7 rounded-2xl bg-[#3B82F6] hover:bg-blue-600 active:scale-[0.98] text-base font-bold text-white inline-flex items-center justify-center gap-2.5 shadow-lg shadow-blue-500/25 transition-all"
                >
                  <Camera className="w-5 h-5" />
                  Tap to Start Camera
                </button>
              </div>
            )}

            {cameraStatus === 'starting' && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121212]/90 text-zinc-300 p-4 text-center"
                style={{ zIndex: 3 }}
              >
                <Camera className="w-8 h-8 text-[#3B82F6] animate-pulse" />
                <p className="text-sm font-medium">Starting camera stream...</p>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121212] text-zinc-300 p-5 text-center"
                style={{ zIndex: 3 }}
              >
                <Camera className="w-9 h-9 text-red-500" />
                <div className="max-w-sm rounded-xl bg-red-500/10 border border-red-500/40 px-3.5 py-2.5">
                  <p className="text-xs font-mono font-semibold text-red-500 break-words">
                    {errorMessage}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartCamera}
                  className="min-h-[52px] px-6 rounded-2xl bg-[#3B82F6] hover:bg-blue-600 active:scale-[0.98] text-base font-bold text-white inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all"
                >
                  <RefreshCw className="w-4 h-4" />
                  Tap to Start Camera
                </button>
              </div>
            )}

            {cameraStatus === 'active' && torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                style={{ zIndex: 3 }}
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

          <div className="mt-2 px-1 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-zinc-400">
            <span>
              Video: {videoDimensions.width} x {videoDimensions.height}
            </span>
            <span className="truncate max-w-full">
              Camera:{' '}
              {activeCameraLabel ||
                (cameraStatus === 'active' ? 'Default Camera' : 'Idle')}
            </span>
          </div>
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
