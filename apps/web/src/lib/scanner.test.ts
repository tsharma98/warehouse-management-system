import { describe, expect, it, vi } from 'vitest';
import { cameraAvailability, classifyCameraError, readDecodedText, startScanSession, type ScannerControls, type StartDecoder } from './scanner';

/** A decoder whose start and frames are driven by the test. */
function fakeDecoder() {
  let emit: (text: string) => void = () => {};
  let resolve: (controls: ScannerControls) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const stop = vi.fn();
  const start: StartDecoder = (onText) => {
    emit = onText;
    return new Promise<ScannerControls>((res, rej) => {
      resolve = res;
      reject = rej;
    });
  };
  return { start, stop, frame: (text: string) => emit(text), ready: () => resolve({ stop }), fail: (error: unknown) => reject(error) };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('startScanSession', () => {
  it('reports the first decoded value once and releases the camera', async () => {
    const decoder = fakeDecoder();
    const onResult = vi.fn();
    startScanSession(decoder.start, { onResult, onError: vi.fn() });
    decoder.ready();
    await flush();
    decoder.frame('  DRY-B1 ');
    decoder.frame('DRY-B1');
    decoder.frame('COLD-A1');
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('DRY-B1');
    expect(decoder.stop).toHaveBeenCalledTimes(1);
  });

  it('releases a camera that starts after the scanner was closed', async () => {
    const decoder = fakeDecoder();
    const onReady = vi.fn();
    const session = startScanSession(decoder.start, { onResult: vi.fn(), onError: vi.fn(), onReady });
    session.stop();
    decoder.ready();
    await flush();
    expect(decoder.stop).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('releases the camera once when closed twice, and ignores frames afterwards', async () => {
    const decoder = fakeDecoder();
    const onResult = vi.fn();
    const session = startScanSession(decoder.start, { onResult, onError: vi.fn() });
    decoder.ready();
    await flush();
    session.stop();
    session.stop();
    decoder.frame('RCV-01');
    expect(decoder.stop).toHaveBeenCalledTimes(1);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('handles a frame decoded before the camera start resolved', async () => {
    const decoder = fakeDecoder();
    const onResult = vi.fn();
    startScanSession(decoder.start, { onResult, onError: vi.fn() });
    decoder.frame('MILK-1L');
    decoder.ready();
    await flush();
    expect(onResult).toHaveBeenCalledWith('MILK-1L');
    expect(decoder.stop).toHaveBeenCalledTimes(1);
  });

  it('reports a refused permission as a usable failure', async () => {
    const decoder = fakeDecoder();
    const onError = vi.fn();
    startScanSession(decoder.start, { onResult: vi.fn(), onError });
    decoder.fail(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    await flush();
    expect(onError).toHaveBeenCalledWith('denied');
  });

  it('reports a decoder that throws while starting', async () => {
    const onError = vi.fn();
    startScanSession(() => {
      throw new TypeError('no mediaDevices');
    }, { onResult: vi.fn(), onError });
    await flush();
    expect(onError).toHaveBeenCalledWith('failed');
  });

  it('keeps scanning after a label with several values, and never fills the field with it', async () => {
    const decoder = fakeDecoder();
    const onResult = vi.fn();
    const onUnreadable = vi.fn();
    startScanSession(decoder.start, { onResult, onError: vi.fn(), onUnreadable });
    decoder.ready();
    await flush();
    decoder.frame('0108900000000011\u001d10R-OLD');
    expect(onUnreadable).toHaveBeenCalledTimes(1);
    expect(onResult).not.toHaveBeenCalled();
    expect(decoder.stop).not.toHaveBeenCalled();
    decoder.frame('R-OLD');
    expect(onResult).toHaveBeenCalledWith('R-OLD');
  });
});

describe('camera support and errors', () => {
  it('needs a secure page and getUserMedia', () => {
    expect(cameraAvailability({ isSecureContext: false, hasGetUserMedia: true })).toBe('insecure');
    expect(cameraAvailability({ isSecureContext: true, hasGetUserMedia: false })).toBe('unsupported');
    expect(cameraAvailability({ isSecureContext: true, hasGetUserMedia: true })).toBe('ok');
  });

  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'no-camera'],
    ['OverconstrainedError', 'no-camera'],
    ['NotReadableError', 'in-use'],
    ['SomethingElse', 'failed'],
  ])('maps %s to %s', (name, failure) => {
    expect(classifyCameraError({ name })).toBe(failure);
  });

  it('maps an unknown value to a failure', () => {
    expect(classifyCameraError('oops')).toBe('failed');
  });
});

describe('readDecodedText', () => {
  it('keeps the code as printed, without surrounding spaces', () => {
    expect(readDecodedText(' 8900000000011\n')).toEqual({ ok: true, value: '8900000000011' });
  });

  it('refuses empty labels and labels with several values', () => {
    expect(readDecodedText('   ').ok).toBe(false);
    expect(readDecodedText('A\u001dB').ok).toBe(false);
  });
});
