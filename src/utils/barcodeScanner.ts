import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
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
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 150,
    delayBetweenScanSuccess: 500,
  });
}

export interface ContinuousDecodeHandle {
  engine: 'native' | 'zxing';
  stop: () => void;
}

/**
 * Starts continuous barcode/QR scanning directly from an active HTMLVideoElement.
 * Prefers native window.BarcodeDetector and falls back automatically to @zxing/browser.
 */
export async function startContinuousVideoDecoder(
  videoElement: HTMLVideoElement,
  onDetected: (code: string) => void
): Promise<ContinuousDecodeHandle> {
  let stopped = false;

  const nativeDetector = await createNativeBarcodeDetector();
  if (nativeDetector && !stopped) {
    let timerId: number | null = null;
    let busy = false;

    const scanFrame = async () => {
      if (stopped) return;
      if (!busy && videoElement.readyState >= 2 && videoElement.videoWidth > 0) {
        busy = true;
        try {
          const results = await nativeDetector.detect(videoElement);
          if (!stopped && results && results.length > 0) {
            const val = results[0]?.rawValue?.trim();
            if (val) {
              onDetected(val);
            }
          }
        } catch {
          // Ignore single-frame detection errors
        } finally {
          busy = false;
        }
      }
      if (!stopped) {
        timerId = window.setTimeout(scanFrame, 120);
      }
    };

    timerId = window.setTimeout(scanFrame, 120);

    return {
      engine: 'native',
      stop: () => {
        stopped = true;
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
      },
    };
  }

  // Fallback to @zxing/browser when BarcodeDetector is unavailable
  const reader = createZxingReader();
  let controls: IScannerControls | null = null;

  controls = await reader.decodeFromVideoElement(videoElement, (result) => {
    if (stopped) return;
    if (result) {
      const text = result.getText()?.trim();
      if (text) {
        onDetected(text);
      }
    }
  });

  if (stopped && controls) {
    controls.stop();
  }

  return {
    engine: 'zxing',
    stop: () => {
      stopped = true;
      try {
        controls?.stop();
      } catch {
        // Ignore
      }
    },
  };
}
