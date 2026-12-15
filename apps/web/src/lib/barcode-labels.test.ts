import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BarcodeFormat, BinaryBitmap, Code128Reader, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from '@zxing/library';
import { describe, expect, it } from 'vitest';
import { CODE128_PATTERNS, CODE128_QUIET, code128Svg, code128Widths, qrModules, qrSvg } from './barcode-labels';
import { DEMO_LABELS } from './demo-label-set';

const WHITE = 0xffffffff | 0;
const BLACK = 0xff000000 | 0;

/** Decodes a raster with ZXing, accepting only `format`. */
function decode(pixels: Int32Array, width: number, height: number, format: BarcodeFormat): string {
  const reader = new MultiFormatReader();
  reader.setHints(new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [format]], [DecodeHintType.TRY_HARDER, true]]));
  return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, width, height)))).getText();
}

function rasterCode128(text: string, scale = 3, height = 40) {
  const quiet = new Array<number>(CODE128_QUIET).fill(0);
  const modules = [...quiet, ...code128Widths(text).flatMap((width, index) => new Array<number>(width).fill(index % 2 === 0 ? 1 : 0)), ...quiet];
  const width = modules.length * scale;
  const pixels = new Int32Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) pixels[y * width + x] = modules[Math.floor(x / scale)] ? BLACK : WHITE;
  return decode(pixels, width, height, BarcodeFormat.CODE_128);
}

function rasterQr(text: string, scale = 4) {
  const { size, dark } = qrModules(text);
  const width = size * scale;
  const pixels = new Int32Array(width * width);
  for (let y = 0; y < width; y += 1) for (let x = 0; x < width; x += 1) pixels[y * width + x] = dark(Math.floor(x / scale), Math.floor(y / scale)) ? BLACK : WHITE;
  return decode(pixels, width, width, BarcodeFormat.QR_CODE);
}

describe('Code 128', () => {
  it('uses the same symbol table as the ZXing reader', () => {
    const reference = (Code128Reader as unknown as { CODE_PATTERNS: Int32Array[] }).CODE_PATTERNS;
    expect(CODE128_PATTERNS.length).toBe(reference.length);
    CODE128_PATTERNS.forEach((pattern, index) => expect([...pattern].map(Number)).toEqual([...reference[index]!]));
  });

  it('refuses characters outside printable ASCII', () => {
    expect(() => code128Widths('BAD\u001dCODE')).toThrow(RangeError);
  });
});

describe('demonstration labels', () => {
  const fixture = readFileSync(fileURLToPath(new URL('../../../api/scripts/demo.ts', import.meta.url)), 'utf8');

  it.each(DEMO_LABELS.map((label) => [label.code]))('%s is a code of the demo fixture', (code) => {
    expect(fixture).toContain(`'${code}'`);
  });

  it.each(DEMO_LABELS.map((label) => [label.code]))('%s decodes from its Code 128 and its QR code', (code) => {
    expect(rasterCode128(code)).toBe(code);
    expect(rasterQr(code)).toBe(code);
  });

  it('renders SVG with the code in its accessible name', () => {
    expect(code128Svg('DRY-B1')).toContain('aria-label="Code 128: DRY-B1"');
    expect(qrSvg('R-OLD')).toContain('aria-label="QR code: R-OLD"');
  });
});
