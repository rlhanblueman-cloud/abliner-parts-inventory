import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

export const BARCODE_DETECTOR_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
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
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

export interface ContinuousDecodeHandle {
  engine: 'native' | 'zxing';
  stop: () => void;
}

/**
 * Draws live frames from an active hidden/1px <video> onto a visible <canvas>
 * inside a requestAnimationFrame loop, and runs BarcodeDetector (or ZXing fallback)
 * directly on the canvas frames.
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

  const ctx = canvasElement.getContext('2d', { willReadFrequently: true });
  const nativeDetector = await createNativeBarcodeDetector();
  const zxingReader = nativeDetector ? null : createZxingReader();
  const engine: 'native' | 'zxing' = nativeDetector ? 'native' : 'zxing';

  const detectFromCanvas = async () => {
    if (stopped || detectBusy) return;
    const now = performance.now();
    if (now - lastDetectTime < 140) return;

    detectBusy = true;
    lastDetectTime = now;

    try {
      if (nativeDetector) {
        const results = await nativeDetector.detect(canvasElement);
        if (!stopped && results && results.length > 0) {
          const val = results[0]?.rawValue?.trim();
          if (val) {
            onDetected(val);
          }
        }
      } else if (zxingReader) {
        const result = zxingReader.decodeFromCanvas(canvasElement);
        if (!stopped && result) {
          const text = result.getText()?.trim();
          if (text) {
            onDetected(text);
          }
        }
      }
    } catch {
      // Expected on frames without a readable barcode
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
      void detectFromCanvas();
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
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
