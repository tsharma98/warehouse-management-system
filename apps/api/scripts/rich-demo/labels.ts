/**
 * Writes the rich demo label sheet (DATA-01): docs/demo/rich-demo-labels.html, with a Code 128
 * barcode and a QR code for every FC01 location, product barcode and fixture batch. It reuses the
 * existing label mechanism (apps/web/src/lib/barcode-labels), reads no database and sends no
 * command. Run: `pnpm demo:populate:labels`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { code128Svg, escapeXml, qrSvg } from '../../../web/src/lib/barcode-labels.js';
import { CATEGORY_NAMES, FIXTURE, LOCATIONS, SKUS, ZONES, batchCode } from './catalog.js';
import { INBOUND } from './plan.js';

interface Label {
  code: string;
  note: string;
}

const zoneName = new Map(ZONES.map((zone) => [zone.code, zone.name]));
const groups: { title: string; labels: Label[] }[] = [
  { title: 'Locations', labels: LOCATIONS.map((location) => ({ code: location.code, note: `${zoneName.get(location.zone)} · ${location.type}${location.capabilities.length ? ` · ${location.capabilities.join(', ')}` : ''}` })) },
  { title: 'Product barcodes', labels: SKUS.map((sku) => ({ code: sku.barcode, note: `${sku.name} (${sku.code}, ${CATEGORY_NAMES[sku.category]})` })) },
  {
    title: 'Batches',
    labels: [
      ...SKUS.flatMap((sku) => sku.lots.map((lot) => batchCode(sku, lot)).filter((code): code is string => code !== null).map((code) => ({ code, note: sku.name }))),
      // Scenario batches (PO-0025 onwards) that are not catalog lots.
      ...INBOUND.flatMap((order) => order.lines.flatMap((line) => line.receive
        .filter((layer) => layer.batch !== null)
        .map((layer) => ({ code: layer.batch!, note: `${SKUS.find((sku) => sku.code === line.sku)!.name} (${order.code})` })))),
    ].filter((label, index, all) => all.findIndex((other) => other.code === label.code) === index),
  },
];

const sections = groups
  .map((group) => `<section><h2>${escapeXml(group.title)} (${group.labels.length})</h2><div class="grid">${group.labels
    .map((label) => `<figure class="label">
  <figcaption>${escapeXml(label.note)}</figcaption>
  <div class="codes"><div class="bar">${code128Svg(label.code)}</div><div class="qr">${qrSvg(label.code)}</div></div>
  <p class="text">${escapeXml(label.code)}</p>
</figure>`)
    .join('\n')}</div></section>`)
  .join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WMS rich demonstration labels (${FIXTURE.warehouse.code})</title>
<style>
  body { margin: 0; padding: 24px; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #182230; background: #f7f9fc; }
  header, section { max-width: 1200px; margin: 0 auto; }
  h1 { font-size: 24px; font-weight: 600; margin: 0 0 6px; }
  h2 { font-size: 16px; font-weight: 600; margin: 28px 0 10px; }
  p.lead { color: #526176; margin: 4px 0; max-width: 80ch; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; }
  .label { margin: 0; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; break-inside: avoid; }
  figcaption { font-size: 11px; color: #526176; margin-bottom: 6px; min-height: 2.8em; }
  .codes { display: flex; align-items: center; gap: 10px; }
  .bar { flex: 1; } .bar svg { width: 100%; height: 64px; display: block; }
  .qr svg { width: 88px; height: 88px; display: block; }
  .text { margin: 6px 0 0; font: 600 15px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .03em; }
  @media print { body { background: #fff; padding: 0; } .label { border-color: #8492a6; } }
</style>
</head>
<body>
<header>
  <h1>WMS rich demonstration labels — ${escapeXml(FIXTURE.warehouse.name)}</h1>
  <p class="lead"><strong>Synthetic demonstration data only.</strong> Every code is configured by <code>pnpm demo:populate</code> (apps/api/scripts/rich-demo) and is accepted only in warehouse ${FIXTURE.warehouse.code}. Product barcodes are EAN-13 in the GS1 restricted-circulation range (prefix 29), never assigned to a real product.</p>
  <p class="lead">Each label holds the same code twice: a Code 128 barcode and a QR code. In the worker app, tap the camera button beside a scan field and aim at either one. The code fills that field only; the server still validates it on confirmation. Package codes are created during packing and are not printed here.</p>
</header>
${sections}
</body>
</html>
`;

const target = fileURLToPath(new URL('../../../../docs/demo/rich-demo-labels.html', import.meta.url));
mkdirSync(fileURLToPath(new URL('../../../../docs/demo/', import.meta.url)), { recursive: true });
writeFileSync(target, html);
console.info(`Wrote ${groups.reduce((sum, group) => sum + group.labels.length, 0)} labels to ${target}`);
