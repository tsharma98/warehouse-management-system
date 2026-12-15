/**
 * Writes the demonstration label sheet (UX-01): docs/demo/demo-labels.html, a self-contained page
 * with a Code 128 barcode and a QR code for every demo identifier. It reads no database and sends
 * no command. Run: `pnpm demo:labels`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { code128Svg, escapeXml, qrSvg } from '../src/lib/barcode-labels';
import { DEMO_LABELS } from '../src/lib/demo-label-set';

const target = fileURLToPath(new URL('../../../docs/demo/demo-labels.html', import.meta.url));

const groups = ['Location', 'Product', 'Product barcode', 'Batch'] as const;
const sections = groups
  .map((kind) => {
    const cards = DEMO_LABELS.filter((label) => label.kind === kind)
      .map(
        (label) => `<figure class="label">
  <figcaption><span class="kind">${escapeXml(kind)}</span><span class="note">${escapeXml(label.note)}</span></figcaption>
  <div class="codes"><div class="bar">${code128Svg(label.code)}</div><div class="qr">${qrSvg(label.code)}</div></div>
  <p class="text">${escapeXml(label.code)}</p>
</figure>`,
      )
      .join('\n');
    return `<section><h2>${escapeXml(kind === 'Product barcode' ? 'Product barcodes' : `${kind}s`)}</h2><div class="grid">${cards}</div></section>`;
  })
  .join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WMS demonstration labels</title>
<style>
  body { margin: 0; padding: 24px; font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #182230; background: #f7f9fc; }
  header { max-width: 1100px; margin: 0 auto 20px; }
  h1 { font-size: 24px; font-weight: 600; margin: 0 0 6px; }
  h2 { font-size: 16px; font-weight: 600; margin: 28px 0 10px; }
  p.lead { color: #526176; margin: 4px 0; max-width: 72ch; }
  section { max-width: 1100px; margin: 0 auto; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 14px; }
  .label { margin: 0; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; break-inside: avoid; }
  figcaption { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; color: #526176; margin-bottom: 8px; }
  .kind { font-weight: 600; color: #4539b8; text-transform: uppercase; letter-spacing: .04em; }
  .codes { display: flex; align-items: center; gap: 14px; }
  .bar { flex: 1; } .bar svg { width: 100%; height: 96px; display: block; }
  .qr svg { width: 132px; height: 132px; display: block; }
  .text { margin: 8px 0 0; font: 600 20px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .04em; }
  @media print { body { background: #fff; padding: 0; } .label { border-color: #8492a6; } }
</style>
</head>
<body>
<header>
  <h1>WMS demonstration labels</h1>
  <p class="lead"><strong>Synthetic demonstration data only.</strong> Each code is configured by the demo fixture (<code>apps/api/scripts/demo.ts</code>) and is accepted only by a warehouse filled with <code>pnpm demo</code> or <code>pnpm demo:setup</code>.</p>
  <p class="lead">Each label holds the same code twice: a Code 128 barcode and a QR code. In the worker app, tap the camera button beside a scan field, then aim at either one. The code fills that field only; nothing is sent until you confirm. A code that does not fit the task is refused by the server, as when typed.</p>
  <p class="lead">Batch codes for a new receipt are chosen at receipt time and are not printed here. Package codes are created during packing.</p>
</header>
${sections}
</body>
</html>
`;

mkdirSync(fileURLToPath(new URL('../../../docs/demo/', import.meta.url)), { recursive: true });
writeFileSync(target, html);
console.info(`Wrote ${DEMO_LABELS.length} labels to ${target}`);
