import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

export const BARCODE_DETECTOR_FORMATS = [
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'qr_code',
] as const;

export interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

export function formatCameraError(err: unknown): string {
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

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore individual track stop failures
      }
    });
  } catch {
    // Ignore
  }
}

export async function enumerateVideoCameras(): Promise<CameraDeviceOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput' && d.deviceId)
    .map((d, index) => ({
      deviceId: d.deviceId,
      label: d.label?.trim() || `Camera ${index}`,
    }));
}

async function createNativeBarcodeDetector(): Promise<NativeBarcodeDetector | null> {
  const win = window as unknown as {
    BarcodeDetector?: NativeBarcodeDetectorConstructor;
  };
  const DetectorClass = win.BarcodeDetector;
  if (!DetectorClass) return null;

  try {
    let formatsToUse: string[] = [...BARCODE_DETECTOR_FORMATS];
    if (typeof DetectorClass.getSupportedFormats === 'function') {
      const supported = await DetectorClass.getSupportedFormats();
      const filtered = BARCODE_DETECTOR_FORMATS.filter((f) => supported.includes(f));
      if (filtered.length === 0) {
        return null;
      }
      formatsToUse = filtered;
    }
    return new DetectorClass({ formats: formatsToUse });
  } catch {
    return null;
  }
}

function createZxingReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

export interface ContinuousDecodeHandle {
  engine: 'native' | 'zxing';
  stop: () => void;
}

const STABILITY_WINDOW_MS = 400;
const CROP_WIDTH_RATIO = 0.75;
const CROP_HEIGHT_RATIO = 0.35;

/**
 * Draws live frames from an active hidden/1px <video> onto a visible <canvas>
 * inside a requestAnimationFrame loop, crops strictly to the center 75% x 35%
 * blue guide box onto an offscreen canvas, and requires 2 consecutive identical
 * reads within 400ms before triggering onDetected.
 */
export async function startCanvasVideoScanner(
  videoElement: HTMLVideoElement,
  canvasElement: HTMLCanvasElement,
  onDetected: (code: string) => void,
  onDimensions?: (width: number, height: number) => void
): Promise<ContinuousDecodeHandle> {
  let stopped = false;
  let rafId: number | null = null;
  let detectBusy = false;
  let lastDetectTime = 0;
  let lastCandidate: { code: string; time: number } | null = null;

  const ctx = canvasElement.getContext('2d', { willReadFrequently: true });
  const cropCanvas = document.createElement('canvas');
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });

  const nativeDetector = await createNativeBarcodeDetector();
  const zxingReader = nativeDetector ? null : createZxingReader();
  const engine: 'native' | 'zxing' = nativeDetector ? 'native' : 'zxing';

  const handleCandidateRead = (rawValue: string | undefined) => {
    const normalized = rawValue?.trim().toUpperCase();
    if (!normalized || stopped) return;

    const now = performance.now();
    if (
      lastCandidate &&
      lastCandidate.code === normalized &&
      now - lastCandidate.time <= STABILITY_WINDOW_MS
    ) {
      lastCandidate = null;
      onDetected(normalized);
    } else {
      lastCandidate = { code: normalized, time: now };
    }
  };

  const detectFromCroppedRegion = async () => {
    if (stopped || detectBusy || !cropCtx) return;
    const now = performance.now();
    if (now - lastDetectTime < 100) return;

    const cw = canvasElement.width;
    const ch = canvasElement.height;
    if (cw <= 0 || ch <= 0) return;

    detectBusy = true;
    lastDetectTime = now;

    try {
      // Match the visible object-fit: cover viewport so center 75% x 35% aligns with the blue box
      const elW = canvasElement.clientWidth || cw;
      const elH = canvasElement.clientHeight || ch;
      const containerRatio = elW / elH;
      const sourceRatio = cw / ch;

      let visibleW = cw;
      let visibleH = ch;
      if (sourceRatio > containerRatio) {
        visibleW = ch * containerRatio;
      } else {
        visibleH = cw / containerRatio;
      }

      const cropW = Math.max(1, Math.min(cw, Math.round(visibleW * CROP_WIDTH_RATIO)));
      const cropH = Math.max(1, Math.min(ch, Math.round(visibleH * CROP_HEIGHT_RATIO)));
      const cropX = Math.max(0, Math.round((cw - cropW) / 2));
      const cropY = Math.max(0, Math.round((ch - cropH) / 2));

      if (cropCanvas.width !== cropW || cropCanvas.height !== cropH) {
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
      }

      cropCtx.drawImage(canvasElement, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

      if (nativeDetector) {
        const results = await nativeDetector.detect(cropCanvas);
        if (!stopped && results && results.length > 0) {
          handleCandidateRead(results[0]?.rawValue);
        }
      } else if (zxingReader) {
        const result = zxingReader.decodeFromCanvas(cropCanvas);
        if (!stopped && result) {
          handleCandidateRead(result.getText());
        }
      }
    } catch {
      // Expected on frames without a readable barcode inside the target rectangle
    } finally {
      detectBusy = false;
    }
  };

  const renderLoop = () => {
    if (stopped) return;

    if (
      ctx &&
      videoElement.readyState >= 2 &&
      videoElement.videoWidth > 0 &&
      videoElement.videoHeight > 0
    ) {
      const vw = videoElement.videoWidth;
      const vh = videoElement.videoHeight;

      if (canvasElement.width !== vw || canvasElement.height !== vh) {
        canvasElement.width = vw;
        canvasElement.height = vh;
        onDimensions?.(vw, vh);
      }

      ctx.drawImage(videoElement, 0, 0, canvasElement.width, canvasElement.height);
      void detectFromCroppedRegion();
    }

    if (!stopped) {
      rafId = window.requestAnimationFrame(renderLoop);
    }
  };

  rafId = window.requestAnimationFrame(renderLoop);

  return {
    engine,
    stop: () => {
      stopped = true;
      lastCandidate = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
