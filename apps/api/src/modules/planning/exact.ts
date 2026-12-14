/** Nonnegative rational arithmetic; round HALF UP only when formatting, never before staffing ceilings. */
export class Exact {
    constructor(readonly n: bigint, readonly d = 1n) { if (n < 0n || d <= 0n)
        throw new RangeError('Invalid nonnegative rational'); }
    static decimal(s: string): Exact { const [whole, fraction = ''] = s.split('.'); return new Exact(BigInt(whole! + fraction), 10n ** BigInt(fraction.length)); }
    add(b: Exact): Exact { const n = this.n * b.d + b.n * this.d, d = this.d * b.d; let a = n, c = d; while (c) {
        const r = a % c;
        a = c;
        c = r;
    } return new Exact(n / a, d / a); }
    mul(b: Exact): Exact { return new Exact(this.n * b.n, this.d * b.d); }
    div(b: Exact): Exact { return new Exact(this.n * b.d, this.d * b.n); }
    ceil(): bigint { return (this.n + this.d - 1n) / this.d; }
    format(places: number): string { const scale = 10n ** BigInt(places); const rounded = (this.n * scale * 2n + this.d) / (this.d * 2n); const s = rounded.toString().padStart(places + 1, '0'); return places ? `${s.slice(0, -places)}.${s.slice(-places)}` : s; }
    fraction() { return { numerator: this.n.toString(), denominator: this.d.toString() }; }
}
export const max0 = (n: bigint) => n > 0n ? n : 0n;
