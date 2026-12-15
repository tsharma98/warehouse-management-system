/**
 * Printable demonstration labels (UX-01): Code 128 (subset B) and QR code as SVG. Used only by
 * `scripts/demo-labels.ts`; nothing in the application imports it. The tests decode every symbol
 * with ZXing's own readers, so a label that renders is a label a scanner can read.
 */
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';

/** Bar and space widths of the 107 Code 128 symbols, 0–102 data, 103–105 start A/B/C, 106 stop. */
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
] as const;

const START_B = 104;
const STOP = 106;
/** Quiet zone on each side, in modules (the standard asks for at least 10). */
export const CODE128_QUIET = 10;

/** Alternating bar/space module widths of `text` in Code 128 subset B (printable ASCII only). */
export function code128Widths(text: string): number[] {
  if (!/^[\x20-\x7e]+$/.test(text)) throw new RangeError(`Code 128 B takes printable ASCII only: ${JSON.stringify(text)}`);
  const values = [...text].map((char) => char.charCodeAt(0) - 32);
  const check = (START_B + values.reduce((sum, value, index) => sum + value * (index + 1), 0)) % 103;
  return [START_B, ...values, check, STOP].flatMap((symbol) => [...CODE128_PATTERNS[symbol]!].map(Number));
}

/** Code 128 as SVG, one unit per module, with quiet zones. Scale it with CSS. */
export function code128Svg(text: string, height = 40): string {
  const widths = code128Widths(text);
  const total = widths.reduce((sum, width) => sum + width, 0) + 2 * CODE128_QUIET;
  let x = CODE128_QUIET;
  const bars: string[] = [];
  widths.forEach((width, index) => {
    if (index % 2 === 0) bars.push(`M${x} 0h${width}v${height}h-${width}z`);
    x += width;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" shape-rendering="crispEdges" role="img" aria-label="Code 128: ${escapeXml(text)}"><rect width="${total}" height="${height}" fill="#fff"/><path fill="#000" d="${bars.join('')}"/></svg>`;
}

/** The dark modules of a QR code for `text`, with a four-module margin. */
export function qrModules(text: string): { size: number; dark: (x: number, y: number) => boolean } {
  const hints = new Map<EncodeHintType, unknown>([[EncodeHintType.MARGIN, 4]]);
  const matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints);
  return { size: matrix.getWidth(), dark: (x, y) => matrix.get(x, y) };
}

/** QR code as SVG, one unit per module. */
export function qrSvg(text: string): string {
  const { size, dark } = qrModules(text);
  const cells: string[] = [];
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (dark(x, y)) cells.push(`M${x} ${y}h1v1h-1z`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code: ${escapeXml(text)}"><rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${cells.join('')}"/></svg>`;
}

export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
