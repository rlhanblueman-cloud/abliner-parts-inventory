let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Call synchronously inside a user tap/click handler so mobile browsers
 * allow oscillator audio playback immediately when a barcode is scanned.
 */
export function unlockScannerAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context restrictions
  }
}

/**
 * Crisp supermarket-style scanner beep (~1800Hz for 120ms) + Android vibration (150ms).
 */
export function playSuccessBeep(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(150);
    }
  } catch {
    // Ignore vibration unsupported
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1800, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.01);
    gain.gain.setValueAtTime(0.28, now + 0.095);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.125);
  } catch {
    // Ignore Web Audio errors
  }
}

/**
 * Short double-beep error tone for unrecognized barcodes + double pulse vibration.
 */
export function playNotFoundErrorTone(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([100, 60, 100]);
    }
  } catch {
    // Ignore vibration unsupported
  }

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const beeps = [
      { start: 0, duration: 0.09, freq: 440 },
      { start: 0.14, duration: 0.11, freq: 330 },
    ];

    for (const b of beeps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(b.freq, now + b.start);

      gain.gain.setValueAtTime(0.001, now + b.start);
      gain.gain.exponentialRampToValueAtTime(0.24, now + b.start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + b.start + b.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + b.start);
      osc.stop(now + b.start + b.duration + 0.005);
    }
  } catch {
    // Ignore Web Audio errors
  }
}
