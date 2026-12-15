import type { DecodeHintType } from '@zxing/library';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { cameraAvailability, FAILURE_MESSAGE, SCAN_FORMATS, startScanSession, type ScanFailure, type ScannerControls } from '@/lib/scanner';
import { Dialog } from './dialog';
import { Icon } from './icons';
import { Button } from './ui/button';

/**
 * Starts the rear camera and the ZXing decoder on `video`. Decoding runs on the device; no image
 * leaves it. The decoder is loaded only when a worker opens the scanner.
 */
async function startCamera(video: HTMLVideoElement, onText: (text: string) => void): Promise<ScannerControls> {
  const [{ BrowserMultiFormatReader }, zxing] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
  const hints = new Map<DecodeHintType, unknown>([[zxing.DecodeHintType.POSSIBLE_FORMATS, SCAN_FORMATS.map((format) => zxing.BarcodeFormat[format])]]);
  const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120, delayBetweenScanSuccess: 600 });
  const controls = await reader.decodeFromConstraints(
    { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
    video,
    (result) => {
      if (result) onText(result.getText());
    },
  );
  return {
    stop() {
      controls.stop();
      // Also end the tracks of the preview itself, so the camera light goes off on every browser.
      const stream = video.srcObject;
      if (stream && typeof (stream as MediaStream).getTracks === 'function') (stream as MediaStream).getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    },
  };
}

const browserAvailability = () =>
  cameraAvailability({ isSecureContext: window.isSecureContext, hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function' });

/** The scanning surface. Rendered only while open; unmounting it always releases the camera. */
function ScannerDialog({ label, onDetected, onClose }: { label: string; onDetected: (value: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<'starting' | 'scanning'>('starting');
  const [failure, setFailure] = useState<ScanFailure | null>(() => {
    const availability = browserAvailability();
    return availability === 'ok' ? null : availability;
  });
  const [notice, setNotice] = useState<string | null>(null);
  // The latest callbacks, without restarting the camera when the parent re-renders.
  const deliver = useEffectEvent((value: string) => {
    onDetected(value);
    onClose();
  });

  useEffect(() => {
    const element = video.current;
    if (browserAvailability() !== 'ok' || !element) return;
    const session = startScanSession((onText) => startCamera(element, onText), {
      onReady: () => setStatus('scanning'),
      onError: setFailure,
      onUnreadable: setNotice,
      onResult: (value) => deliver(value),
    });
    return () => session.stop();
  }, []);

  return (
    <Dialog title={label} description="Hold the label inside the frame. The code fills the field; nothing is sent until you confirm." placement="center" onClose={onClose} className="max-w-lg">
      <div className="space-y-4 p-4" data-testid="camera-scanner">
        {failure ? (
          <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-base text-amber-900">
            {FAILURE_MESSAGE[failure]}
          </p>
        ) : (
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-slate-950">
            <video ref={video} className="size-full object-cover" muted playsInline autoPlay aria-hidden="true" />
            {/* Framing guide: a label fits inside the bright corners. */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-[12%] inset-y-[22%] rounded-md border-2 border-white/90 shadow-[0_0_0_999px_rgba(2,6,23,0.45)]" />
            <p className="absolute inset-x-0 bottom-2 text-center text-sm font-medium text-white" aria-live="polite">
              {status === 'starting' ? 'Starting the camera…' : 'Looking for a barcode or QR code…'}
            </p>
          </div>
        )}
        {notice && !failure ? (
          <p role="status" className="text-sm font-medium text-amber-900">
            {notice}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="button" size="lg" variant="outline" className="w-full sm:w-auto" onClick={onClose}>
            <Icon name="edit" className="size-5" />
            Type it instead
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Camera button beside a scan field. The decoded code replaces the field's text and is never submitted. */
export function CameraScanButton({ label, describedBy, fieldId, onDetected }: { label: string; describedBy: string; fieldId: string; onDetected: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const scanned = useRef(false);
  // After a scan, once the dialog has closed (and returned focus to this button), show the filled field.
  useEffect(() => {
    if (open || !scanned.current) return;
    scanned.current = false;
    document.getElementById(fieldId)?.focus();
  }, [open, fieldId]);
  const detected = (value: string) => {
    scanned.current = true;
    onDetected(value);
  };
  return (
    <>
      <Button type="button" variant="outline" className="size-13 shrink-0 px-0 sm:size-13 sm:px-0" aria-label="Scan with camera" aria-describedby={describedBy} title="Scan with camera" onClick={() => setOpen(true)}>
        <Icon name="camera" className="size-6" />
      </Button>
      {open ? <ScannerDialog label={label} onDetected={detected} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
