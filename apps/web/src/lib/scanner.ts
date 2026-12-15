/**
 * Camera scanning without React or a decoder (UX-01), so its rules can be tested on their own.
 *
 * A session reports at most one result, then releases the camera. Every later decoder callback is
 * ignored, so a label held in front of the camera cannot fill a field twice. A scan only fills the
 * field it was opened from: nothing is ever submitted from here.
 */

/** Formats the decoder looks for. Product barcodes, warehouse label symbologies and QR codes. */
export const SCAN_FORMATS = ['QR_CODE', 'CODE_128', 'CODE_39', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'DATA_MATRIX'] as const;

export type ScanFailure = 'insecure' | 'unsupported' | 'denied' | 'no-camera' | 'in-use' | 'failed';

/** What the worker is told, with the way forward: typing the code always works. */
export const FAILURE_MESSAGE: Record<ScanFailure, string> = {
  insecure: 'The camera only works on a secure (https) address. Type the code instead.',
  unsupported: 'This browser cannot use the camera here. Type the code instead.',
  denied: 'Camera access was not allowed. Allow the camera for this site in the browser settings, or type the code instead.',
  'no-camera': 'No camera was found on this device. Type the code instead.',
  'in-use': 'The camera is in use by another app or tab. Close it and try again, or type the code instead.',
  failed: 'The camera could not be started. Try again, or type the code instead.',
};

/** Whether this page may ask for the camera at all. */
export function cameraAvailability(env: { isSecureContext: boolean; hasGetUserMedia: boolean }): 'ok' | 'insecure' | 'unsupported' {
  if (!env.isSecureContext) return 'insecure';
  return env.hasGetUserMedia ? 'ok' : 'unsupported';
}

/** Maps getUserMedia and decoder start-up errors to what the worker can do about them. */
export function classifyCameraError(error: unknown): ScanFailure {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name)) return 'denied';
  if (['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(name)) return 'no-camera';
  if (['NotReadableError', 'TrackStartError', 'AbortError'].includes(name)) return 'in-use';
  return 'failed';
}

export type DecodedValue = { ok: true; value: string } | { ok: false; reason: string };

/**
 * The decoded text exactly as the label holds it, without surrounding spaces. A label that holds
 * several values (control characters, as in GS1 composite labels) is refused rather than split:
 * no composite-label rules are defined, so the field receives only a single plain code.
 */
export function readDecodedText(raw: string): DecodedValue {
  const value = raw.trim();
  if (!value) return { ok: false, reason: 'The label is empty.' };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return { ok: false, reason: 'This label holds several values. Scan a label with only this code, or type it.' };
  return { ok: true, value };
}

export interface ScannerControls {
  stop(): void;
}

/** Starts the camera and decoder. Calls `onText` for every decoded frame until stopped. */
export type StartDecoder = (onText: (text: string) => void) => Promise<ScannerControls>;

export interface ScanSession {
  /** Releases the camera. Safe to call at any time, also before the camera has started, and twice. */
  stop(): void;
}

export function startScanSession(
  start: StartDecoder,
  handlers: {
    onResult: (value: string) => void;
    onError: (failure: ScanFailure) => void;
    onReady?: () => void;
    onUnreadable?: (reason: string) => void;
  },
): ScanSession {
  let done = false;
  let controls: ScannerControls | null = null;
  const release = (target: ScannerControls | null) => {
    try {
      target?.stop();
    } catch {
      // The camera is being released anyway; a failing stop must not keep the dialog open.
    }
  };
  const finish = () => {
    if (done) return false;
    done = true;
    release(controls);
    controls = null;
    return true;
  };

  let started: Promise<ScannerControls>;
  try {
    started = start((raw) => {
      if (done) return;
      const decoded = readDecodedText(raw);
      if (!decoded.ok) {
        handlers.onUnreadable?.(decoded.reason);
        return;
      }
      if (finish()) handlers.onResult(decoded.value);
    });
  } catch (error) {
    started = Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
  started.then(
    (ready) => {
      // Closed, or already answered, while the camera was starting: release it at once.
      if (done) return release(ready);
      controls = ready;
      handlers.onReady?.();
    },
    (error: unknown) => {
      if (done) return;
      done = true;
      handlers.onError(classifyCameraError(error));
    },
  );
  return { stop: () => void finish() };
}
