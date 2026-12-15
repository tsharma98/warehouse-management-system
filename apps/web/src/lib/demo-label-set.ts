/**
 * Identifiers printed on the demonstration label sheet (UX-01). Every value is configured by the
 * synthetic demo fixture `apps/api/scripts/demo.ts` (`pnpm demo`, `pnpm demo:setup`); a test checks
 * that each one appears there. They are the codes the worker scan fields accept: location codes,
 * SKU codes or product barcodes, and batch codes. Never internal database ids.
 */
export interface DemoLabel {
  code: string;
  kind: 'Location' | 'Product' | 'Product barcode' | 'Batch';
  note: string;
}

export const DEMO_LABELS: readonly DemoLabel[] = [
  { code: 'RCV-01', kind: 'Location', note: 'Receiving' },
  { code: 'COLD-A1', kind: 'Location', note: 'Chilled storage' },
  { code: 'COLD-A2', kind: 'Location', note: 'Chilled storage' },
  { code: 'DRY-B1', kind: 'Location', note: 'Ambient storage' },
  { code: 'DRY-B2', kind: 'Location', note: 'Ambient storage' },
  { code: 'CHEM-C1', kind: 'Location', note: 'Chemical storage' },
  { code: 'PACK-01', kind: 'Location', note: 'Packing' },
  { code: 'STAGE-01', kind: 'Location', note: 'Staging' },
  { code: 'QUAR-01', kind: 'Location', note: 'Quarantine' },
  { code: 'MILK-1L', kind: 'Product', note: 'Milk 1 litre (SKU code)' },
  { code: 'RICE-5KG', kind: 'Product', note: 'Rice 5 kg bag (SKU code)' },
  { code: 'DETERGENT', kind: 'Product', note: 'Detergent 1 kg (SKU code)' },
  { code: '8900000000011', kind: 'Product barcode', note: 'Milk 1 litre' },
  { code: '8900000000028', kind: 'Product barcode', note: 'Rice 5 kg bag' },
  { code: '8900000000035', kind: 'Product barcode', note: 'Detergent 1 kg' },
  { code: 'R-OLD', kind: 'Batch', note: 'Rice, earliest expiry (picked first)' },
  { code: 'R-NEW', kind: 'Batch', note: 'Rice, later expiry' },
];
