import { Code } from '@/components/page';
import { QuantityField, ScanField } from '@/components/scan-field';
import type { OutboundDetail } from '../orders/data';

export type Custody = OutboundDetail['custody'];

interface Scan {
  sku: string;
  batch: string;
  quantity: string;
}
/** What was actually scanned and counted, per custody row. */
export type ContentScans = Record<string, Scan>;
const EMPTY: Scan = { sku: '', batch: '', quantity: '' };

/** The scans as a request body. Nothing is prefilled: every value comes from the person verifying. */
export const contentsBody = (custody: Custody, scans: ContentScans) =>
  custody.map((row) => {
    const scan = scans[row.balanceId] ?? EMPTY;
    return { balanceId: row.balanceId, skuScan: scan.sku, batchScan: row.batchCode ? scan.batch : null, quantity: Number(scan.quantity) };
  });

/** Item, batch and counted quantity for every row of a package. */
export function ContentsFields({ custody, scans, onChange, labels, idPrefix }: { custody: Custody; scans: ContentScans; onChange: (scans: ContentScans) => void; labels: { item: string; batch: string; count: string }; idPrefix: string }) {
  return (
    <div className="space-y-3">
      {custody.map((row, index) => {
        const scan = scans[row.balanceId] ?? EMPTY;
        const set = (key: keyof Scan) => (value: string) => onChange({ ...scans, [row.balanceId]: { ...scan, [key]: value } });
        const number = index + 1;
        return (
          <fieldset key={row.balanceId} className="space-y-3 rounded-lg border p-3.5">
            <legend className="px-1 text-sm">
              <Code>{row.skuCode}</Code> · {row.batchCode ? `batch ${row.batchCode}` : 'no batch'} · {row.quantity} at <Code>{row.locationCode}</Code>
            </legend>
            <ScanField id={`${idPrefix}-item-${number}`} label={`${labels.item} ${number}`} value={scan.sku} onChange={set('sku')} required />
            {row.batchCode ? <ScanField id={`${idPrefix}-batch-${number}`} label={`${labels.batch} ${number}`} value={scan.batch} onChange={set('batch')} required /> : null}
            <QuantityField id={`${idPrefix}-count-${number}`} label={`${labels.count} ${number}`} value={scan.quantity} onChange={set('quantity')} />
          </fieldset>
        );
      })}
    </div>
  );
}
