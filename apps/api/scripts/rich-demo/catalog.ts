/**
 * Rich demonstration catalog (DATA-01): a synthetic multi-category e-commerce fulfilment centre.
 * Pure data and deterministic helpers; no I/O. Every name, code and barcode here is invented.
 *
 * Mapping onto the supported model (docs/RICH_DEMO_DATA_HANDOFF.md §3):
 * - There is no product-category field: the category is the SKU code prefix (GRO-, DAI-, …).
 * - There is no selling-price field: `unitCost` is the only money attribute of a SKU.
 * - Barcodes are EAN-13 in the GS1 restricted-circulation range (prefix 29), which is never
 *   assigned to a real product, with a valid check digit.
 * - Capabilities are matching labels: a SKU that requires one is accepted only where a location
 *   offers it (the existing placement rule). The application attaches no other meaning to them.
 */

export const FIXTURE = {
  /** Version of the fixture: part of every deterministic idempotency key. */
  version: 'rich-demo-v1',
  warehouse: { code: 'FC01', name: 'Multi-category Fulfilment Centre (synthetic demo)', timezone: 'Asia/Kolkata', currency: 'INR' },
} as const;

export const CAP = { CHILLED: 'CHILLED', CHEMICAL: 'CHEMICAL', SECURE: 'SECURE', BULKY: 'BULKY' } as const;
const ALL_CAPS = [CAP.BULKY, CAP.CHEMICAL, CAP.CHILLED, CAP.SECURE];

// ------------------------------------------------------------------ people

export interface PersonDef {
  username: string;
  displayName: string;
  role: 'MANAGER' | 'WORKER';
}

const WORKER_NAMES = [
  'Arjun Patil', 'Meera Iyer', 'Rahul Verma', 'Sneha Kulkarni', 'Imran Shaikh', 'Kavya Reddy', 'Deepak Yadav',
  'Pooja Nair', 'Sanjay Gupta', 'Fatima Khan', 'Rohit Joshi', 'Lakshmi Menon', 'Vivek Singh', 'Nisha Das',
  'Karan Malhotra', 'Divya Pillai', 'Suresh Kumar', 'Anjali Bose', 'Manoj Tiwari', 'Ritu Chawla',
];

export const PEOPLE: PersonDef[] = [
  { username: 'fc.manager1', displayName: 'Ananya Rao (shift manager)', role: 'MANAGER' },
  { username: 'fc.manager2', displayName: 'Vikram Mehta (inventory manager)', role: 'MANAGER' },
  ...WORKER_NAMES.map((name, index) => ({ username: `fc.worker${String(index + 1).padStart(2, '0')}`, displayName: name, role: 'WORKER' as const })),
];

/** `w(1)` is fc.worker01. */
export const w = (n: number): string => `fc.worker${String(n).padStart(2, '0')}`;

// ------------------------------------------------------------------ layout

export interface ZoneDef {
  code: string;
  name: string;
}

export const ZONES: ZoneDef[] = [
  { code: 'RCV', name: 'Receiving docks' },
  { code: 'QRN', name: 'Quarantine and inspection' },
  { code: 'RSV', name: 'Ambient reserve storage' },
  { code: 'FWD', name: 'Forward picking (logical grouping)' },
  { code: 'CLD', name: 'Cold storage 2–8 °C' },
  { code: 'CHM', name: 'Household chemicals' },
  { code: 'ELC', name: 'Electronics secure cage' },
  { code: 'HVY', name: 'Heavy and bulky goods' },
  { code: 'GEN', name: 'Fashion and general goods' },
  { code: 'PCK', name: 'Packing stations' },
  { code: 'DSP', name: 'Dispatch staging lanes' },
];

export type LocationKind = 'RECEIVING' | 'QUARANTINE' | 'STORAGE' | 'PACKING' | 'STAGING';

export interface LocationDef {
  zone: string;
  code: string;
  type: LocationKind;
  capabilities: string[];
  aisle: string;
  rack: string;
  level: string;
  /** Recorded coordinates in metres. The floor plan and 3D view are schematic and arrange by aisle, rack and level. */
  x: number;
  y: number;
  z: number;
  /** Fixed capacity for non-storage locations; storage capacity is derived from the stock plan (see `storageCapacity`). */
  unitCapacity: number | null;
  maxWeightG: number | null;
}

interface Block {
  zone: string;
  prefix: string;
  type: LocationKind;
  capabilities: string[];
  aisles: string[];
  racks: number;
  levels: number;
  /** Floor position of the first aisle (metres). */
  originX: number;
  unitCapacity?: number | null;
  maxWeightG?: number | null;
  /** Capabilities per location index, when they differ inside the block. */
  capabilitiesAt?: (index: number) => string[];
}

const BLOCKS: Block[] = [
  { zone: 'RCV', prefix: 'RCV-D', type: 'RECEIVING', capabilities: [], aisles: ['DOCK'], racks: 6, levels: 1, originX: 0, unitCapacity: 2500, maxWeightG: null,
    capabilitiesAt: (i) => [[CAP.CHILLED], [CAP.CHILLED], [CAP.CHEMICAL], [CAP.SECURE], [CAP.BULKY], []][i]! },
  { zone: 'QRN', prefix: 'QRN-', type: 'QUARANTINE', capabilities: ALL_CAPS, aisles: ['Q'], racks: 4, levels: 1, originX: 6, unitCapacity: 150, maxWeightG: null },
  { zone: 'RSV', prefix: 'RSV-A', type: 'STORAGE', capabilities: [], aisles: ['R1'], racks: 5, levels: 2, originX: 12 },
  { zone: 'RSV', prefix: 'RSV-B', type: 'STORAGE', capabilities: [], aisles: ['R2'], racks: 5, levels: 2, originX: 15 },
  { zone: 'FWD', prefix: 'FWD-A', type: 'STORAGE', capabilities: [], aisles: ['F1', 'F2'], racks: 4, levels: 2, originX: 19 },
  { zone: 'CLD', prefix: 'CLD-C', type: 'STORAGE', capabilities: [CAP.CHILLED], aisles: ['C1', 'C2'], racks: 3, levels: 2, originX: 25 },
  { zone: 'CHM', prefix: 'CHM-H', type: 'STORAGE', capabilities: [CAP.CHEMICAL], aisles: ['H1'], racks: 4, levels: 2, originX: 31 },
  { zone: 'ELC', prefix: 'ELC-E', type: 'STORAGE', capabilities: [CAP.SECURE], aisles: ['E1', 'E2'], racks: 3, levels: 2, originX: 34 },
  { zone: 'HVY', prefix: 'HVY-K', type: 'STORAGE', capabilities: [CAP.BULKY], aisles: ['K1', 'K2'], racks: 4, levels: 1, originX: 40 },
  { zone: 'GEN', prefix: 'GEN-G', type: 'STORAGE', capabilities: [], aisles: ['G1', 'G2'], racks: 3, levels: 2, originX: 46 },
  { zone: 'PCK', prefix: 'PCK-', type: 'PACKING', capabilities: ALL_CAPS, aisles: ['P'], racks: 8, levels: 1, originX: 52, unitCapacity: 250, maxWeightG: null },
  { zone: 'DSP', prefix: 'DSP-L', type: 'STAGING', capabilities: ALL_CAPS, aisles: ['L'], racks: 10, levels: 1, originX: 56, unitCapacity: 400, maxWeightG: null },
];

/** Every location, in creation order. Storage capacity is filled in by `storageCapacity`. */
export const LOCATIONS: LocationDef[] = BLOCKS.flatMap((block) => {
  const out: LocationDef[] = [];
  let index = 0;
  block.aisles.forEach((aisle, a) => {
    for (let rack = 1; rack <= block.racks; rack++) {
      for (let level = 1; level <= block.levels; level++) {
        index++;
        out.push({
          zone: block.zone,
          code: `${block.prefix}${String(index).padStart(2, '0')}`,
          type: block.type,
          capabilities: block.capabilitiesAt ? block.capabilitiesAt(index - 1) : block.capabilities,
          aisle,
          rack: String(rack),
          level: block.levels === 1 ? '0' : String(level),
          x: block.originX + a * 3,
          y: block.levels === 1 ? 0 : Number(((level - 1) * 1.8).toFixed(2)),
          z: Number(((rack - 1) * 2.6).toFixed(2)),
          unitCapacity: block.unitCapacity ?? null,
          maxWeightG: block.maxWeightG ?? null,
        });
      }
    }
  });
  return out;
});

// ------------------------------------------------------------------ products

export type Category = 'GRO' | 'DAI' | 'PKG' | 'BEV' | 'ELE' | 'APP' | 'CHM' | 'PCR' | 'FSH' | 'HOM';

export const CATEGORY_NAMES: Record<Category, string> = {
  GRO: 'Grocery', DAI: 'Dairy and chilled', PKG: 'Packaged food', BEV: 'Beverages', ELE: 'Electronics',
  APP: 'Home appliances', CHM: 'Household chemicals', PCR: 'Personal care', FSH: 'Fashion', HOM: 'Home and kitchen',
};

/** One received batch (or, for untracked SKUs, one receipt) of a completed delivery. */
export interface LotPlan {
  wave: 'A' | 'B' | 'C';
  quantity: number;
  /** Expiry as days after the fixture date; only for expiry-tracked SKUs. */
  expiresIn?: number;
}

export interface SkuDef {
  code: string;
  name: string;
  category: Category;
  unitWeightG: number;
  unitCost: string;
  tracked: boolean;
  requiredCapabilities: string[];
  /** Storage locations, the pick face first when there are two (logical on the baseline). */
  homes: string[];
  /** Mean synthetic demand per day, for the demand history and outbound mix. */
  velocity: number;
  lots: LotPlan[];
  barcode: string;
}

/** EAN-13 check digit of 12 digits. */
export function ean13CheckDigit(digits12: string): number {
  if (!/^\d{12}$/.test(digits12)) throw new RangeError('EAN-13 needs 12 digits before the check digit.');
  const sum = [...digits12].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

const CATEGORY_DIGIT: Record<Category, string> = { GRO: '1', DAI: '2', PKG: '3', BEV: '4', ELE: '5', APP: '6', CHM: '7', PCR: '8', FSH: '9', HOM: '0' };

type Row = [code: string, name: string, weightG: number, cost: string, homes: string[], velocity: number, lots: LotPlan[], tracked?: boolean];
const A = (quantity: number, expiresIn?: number): LotPlan => ({ wave: 'A', quantity, expiresIn });
const B = (quantity: number, expiresIn?: number): LotPlan => ({ wave: 'B', quantity, expiresIn });
const C = (quantity: number, expiresIn?: number): LotPlan => ({ wave: 'C', quantity, expiresIn });

const ROWS: Record<Category, { capabilities: string[]; tracked: boolean; rows: Row[] }> = {
  GRO: { capabilities: [], tracked: true, rows: [
    ['GRO-RICE-BAS-5K', 'Basmati Rice 5 kg', 5000, '520', ['FWD-A01', 'RSV-A01'], 9, [A(120, 300), B(80, 420), C(60, 450)]],
    ['GRO-RICE-SON-25K', 'Sona Masoori Rice 25 kg bag', 25000, '1350', ['HVY-K01'], 2, [A(40, 330), B(30, 400)]],
    ['GRO-ATTA-10K', 'Whole Wheat Atta 10 kg', 10000, '420', ['RSV-A02'], 4, [A(60, 45), B(40, 120)]],
    ['GRO-MAIDA-1K', 'Refined Flour (Maida) 1 kg', 1000, '42', ['RSV-A03'], 5, [A(100, 90), B(80, 150)]],
    ['GRO-DAL-TOOR-1K', 'Toor Dal 1 kg', 1000, '145', ['FWD-A02', 'RSV-A04'], 10, [A(150, 200), B(120, 300), C(80, 320)]],
    ['GRO-DAL-MOONG-1K', 'Moong Dal 1 kg', 1000, '128', ['RSV-A05'], 5, [A(100, 180), B(60, 260)]],
    ['GRO-DAL-CHANA-1K', 'Chana Dal 1 kg', 1000, '92', ['RSV-A06'], 4, [A(90, 210), B(50, 280)]],
    ['GRO-SUGAR-1K', 'Sugar 1 kg', 1000, '44', ['FWD-A03', 'RSV-A07'], 12, [A(200, 365), B(150, 400), C(100, 420)]],
    ['GRO-SALT-1K', 'Iodised Salt 1 kg', 1000, '20', ['RSV-A08'], 6, [A(150, 700), B(100, 720)]],
    ['GRO-OIL-SUN-1L', 'Sunflower Oil 1 L pouch', 920, '135', ['FWD-A04', 'RSV-A09'], 11, [A(180, 150), B(120, 210), C(100, 240)]],
    ['GRO-OIL-MUS-5L', 'Mustard Oil 5 L jar', 4600, '790', ['RSV-A10'], 2, [A(50, 240), B(30, 300)]],
    ['GRO-TEA-500', 'Assam Tea 500 g', 500, '210', ['FWD-A05'], 5, [A(90, 300), B(60, 360)]],
  ] },
  DAI: { capabilities: [CAP.CHILLED], tracked: true, rows: [
    ['DAI-MILK-TON-1L', 'Toned Milk 1 L', 1030, '54', ['CLD-C01', 'CLD-C02'], 30, [A(60, 3), A(120, 6), B(150, 9)]],
    ['DAI-MILK-FCM-500', 'Full Cream Milk 500 ml', 515, '33', ['CLD-C03'], 18, [A(100, 4), B(100, 8)]],
    ['DAI-CURD-400', 'Curd 400 g cup', 420, '38', ['CLD-C04', 'CLD-C05'], 14, [A(80, 5), B(100, 12)]],
    ['DAI-YOG-GRK-100', 'Greek Yogurt 100 g', 105, '45', ['CLD-C06'], 8, [A(60, 10), B(60, 18)]],
    ['DAI-PANEER-200', 'Paneer 200 g', 205, '82', ['CLD-C07'], 9, [A(60, 4), B(60, 8)]],
    ['DAI-BUTTER-500', 'Salted Butter 500 g', 510, '245', ['CLD-C08'], 4, [A(50, 60), B(40, 120)]],
    ['DAI-CHEESE-SL-200', 'Cheese Slices 200 g', 205, '125', ['CLD-C09'], 5, [A(60, 90), B(40, 150)]],
    ['DAI-CREAM-200', 'Fresh Cream 200 ml', 210, '58', ['CLD-C10'], 4, [A(40, 7), B(40, 14)]],
  ] },
  PKG: { capabilities: [], tracked: true, rows: [
    ['PKG-BISC-MARIE-250', 'Marie Biscuits 250 g', 260, '28', ['FWD-A06'], 12, [A(80, 12), A(120, 120), B(120, 150)]],
    ['PKG-BISC-CREAM-120', 'Cream Biscuits 120 g', 125, '18', ['RSV-B01'], 10, [A(150, 100), B(100, 140)]],
    ['PKG-NOODLE-4PK', 'Instant Noodles 4-pack', 290, '48', ['FWD-A07', 'RSV-B02'], 14, [A(100, 60), A(150, 180), B(120, 200)]],
    ['PKG-CORNFL-500', 'Corn Flakes 500 g', 520, '155', ['RSV-B03'], 4, [A(60, 150), B(40, 210)]],
    ['PKG-OATS-1K', 'Rolled Oats 1 kg', 1020, '165', ['RSV-B04'], 3, [A(50, 240), B(30, 300)]],
    ['PKG-CHIPS-SALT-90', 'Salted Potato Chips 90 g', 95, '16', ['FWD-A08'], 16, [A(80, 10), A(150, 75), B(150, 90)]],
    ['PKG-CHOC-DARK-100', 'Dark Chocolate 100 g', 105, '85', ['FWD-A09'], 6, [A(80, 120), B(60, 180)]],
    ['PKG-KETCHUP-1K', 'Tomato Ketchup 1 kg', 1080, '98', ['RSV-B05'], 4, [A(60, 200), B(40, 260)]],
  ] },
  BEV: { capabilities: [], tracked: true, rows: [
    ['BEV-WATER-1L', 'Packaged Drinking Water 1 L', 1050, '9', ['FWD-A10', 'RSV-B06'], 25, [A(240, 180), B(200, 200)]],
    ['BEV-WATER-20L', 'Drinking Water Jar 20 L', 20500, '65', ['HVY-K02'], 3, [A(60, 90), B(40, 120)]],
    ['BEV-JUICE-ORG-1L', 'Orange Juice 1 L', 1080, '92', ['RSV-B07'], 6, [A(40, 8), A(60, 40), B(50, 60)]],
    ['BEV-COLA-2L', 'Cola 2 L bottle', 2100, '68', ['FWD-A11'], 10, [A(150, 120), B(100, 150)]],
    ['BEV-SODA-750', 'Soda Water 750 ml', 790, '18', ['FWD-A12'], 6, [A(100, 150), B(60, 180)]],
    ['BEV-ENERGY-250', 'Energy Drink 250 ml can', 270, '72', ['FWD-A13'], 5, [A(96, 200), B(48, 240)]],
  ] },
  ELE: { capabilities: [CAP.SECURE], tracked: false, rows: [
    ['ELE-PHONE-65-128', 'Smartphone 6.5" 128 GB', 190, '11500', ['ELC-E01', 'ELC-E02'], 1.5, [A(30), B(20)]],
    ['ELE-PHONE-67-256', 'Smartphone 6.7" 256 GB', 205, '17800', ['ELC-E03'], 0.8, [A(15)]],
    ['ELE-EARBUD-TWS', 'True Wireless Earbuds', 60, '1250', ['ELC-E04'], 3, [A(60), B(40)]],
    ['ELE-HEADPH-OVR', 'Over-ear Bluetooth Headphones', 250, '2100', ['ELC-E05'], 1.5, [A(30), B(15)]],
    ['ELE-KEYB-USB', 'Wired USB Keyboard', 520, '450', ['ELC-E06'], 2, [A(40), B(20)]],
    ['ELE-MOUSE-WL', 'Wireless Mouse', 90, '380', ['ELC-E07'], 3, [A(60), B(30)]],
    ['ELE-CHRG-25W', '25 W USB-C Charger', 80, '520', ['ELC-E08'], 4, [A(80), B(60)]],
    ['ELE-PWRBNK-10K', 'Power Bank 10,000 mAh', 230, '820', ['ELC-E09'], 2, [A(40), B(20)]],
    ['ELE-SPKR-BT', 'Portable Bluetooth Speaker', 540, '1450', ['ELC-E10'], 1.2, [A(25)]],
    ['ELE-CABLE-USBC', 'USB-C Cable 1 m', 40, '95', ['ELC-E11'], 6, [A(150), B(100)]],
  ] },
  APP: { capabilities: [CAP.BULKY], tracked: false, rows: [
    ['APP-MIXER-750W', 'Mixer Grinder 750 W', 3600, '2650', ['HVY-K03'], 0.8, [A(30), B(15)]],
    ['APP-KETTLE-15L', 'Electric Kettle 1.5 L', 1050, '780', ['HVY-K04'], 1.5, [A(40), B(20)]],
    ['APP-IRON-1600W', 'Steam Iron 1600 W', 1300, '1150', ['HVY-K05'], 1, [A(30), B(15)]],
    ['APP-FAN-CEIL-1200', 'Ceiling Fan 1200 mm', 4800, '1900', ['HVY-K06'], 0.7, [A(24)]],
    ['APP-FAN-TBL-400', 'Table Fan 400 mm', 3200, '1550', ['HVY-K07'], 0.8, [A(20)]],
    ['APP-INDUCT-2000W', 'Induction Cooktop 2000 W', 2700, '1850', ['HVY-K08'], 0.6, [A(20)]],
  ] },
  CHM: { capabilities: [CAP.CHEMICAL], tracked: true, rows: [
    ['CHM-DET-PWD-1K', 'Detergent Powder 1 kg', 1050, '115', ['CHM-H01'], 6, [A(120, 600), B(80, 700)]],
    ['CHM-DET-LIQ-2L', 'Liquid Detergent 2 L', 2150, '310', ['CHM-H02'], 3, [A(60, 540), B(40, 600)]],
    ['CHM-BLEACH-1L', 'Bleach 1 L', 1100, '62', ['CHM-H03'], 3, [A(60, 365), B(30, 425)]],
    ['CHM-FLOOR-1L', 'Floor Cleaner 1 L', 1080, '108', ['CHM-H04'], 4, [A(80, 540), B(40, 600)]],
    ['CHM-TOILET-500', 'Toilet Cleaner 500 ml', 560, '85', ['CHM-H05'], 3, [A(60, 720), B(30, 780)]],
    ['CHM-DISH-750', 'Dishwash Liquid 750 ml', 800, '99', ['CHM-H06'], 5, [A(100, 540), B(60, 600)]],
  ] },
  PCR: { capabilities: [], tracked: true, rows: [
    ['PCR-SHAMPOO-340', 'Shampoo 340 ml', 370, '180', ['FWD-A14'], 4, [A(60, 540), B(40, 600)]],
    ['PCR-SOAP-4PK', 'Bath Soap 4 × 100 g', 420, '120', ['FWD-A15'], 6, [A(80, 720), B(60, 720)]],
    ['PCR-TPASTE-150', 'Toothpaste 150 g', 170, '78', ['FWD-A16'], 6, [A(100, 540), B(60, 600)]],
    ['PCR-TBRUSH-3PK', 'Toothbrush 3-pack', 60, '65', ['RSV-B09'], 3, [A(120)], false],
    ['PCR-LOTION-400', 'Body Lotion 400 ml', 430, '240', ['RSV-B10'], 2, [A(40, 600), B(20, 660)]],
    ['PCR-FWASH-100', 'Face Wash 100 ml', 115, '135', ['RSV-B08'], 3, [A(60, 540), B(30, 600)]],
  ] },
  FSH: { capabilities: [], tracked: false, rows: [
    ['FSH-TSHIRT-M-NVY', 'Cotton Crew T-shirt, Men, M, Navy', 180, '210', ['GEN-G01'], 4, [A(120), B(60)]],
    ['FSH-JEANS-32-BLU', 'Slim-fit Jeans, Men, 32, Blue', 650, '690', ['GEN-G02'], 2, [A(60), B(30)]],
    ['FSH-KURTA-W-L', 'Cotton Kurta, Women, L', 280, '450', ['GEN-G03'], 2.5, [A(70), B(40)]],
    ['FSH-SHOE-RUN-9', 'Running Shoes, UK 9', 720, '1250', ['GEN-G04'], 1.5, [A(40), B(20)]],
    ['FSH-SANDAL-W-7', 'Casual Sandals, Women, UK 7', 420, '380', ['GEN-G05'], 2, [A(50), B(25)]],
    ['FSH-CAP-BB', 'Baseball Cap', 120, '150', ['GEN-G06'], 2, [A(60), B(30)]],
  ] },
  HOM: { capabilities: [], tracked: false, rows: [
    ['HOM-PAN-NS-24', 'Non-stick Frying Pan 24 cm', 950, '520', ['GEN-G07'], 1.5, [A(40), B(20)]],
    ['HOM-PCOOK-5L', 'Pressure Cooker 5 L', 2600, '1350', ['GEN-G08'], 1, [A(30)]],
    ['HOM-GLASS-6PC', 'Glass Tumbler Set (6 pcs)', 1500, '280', ['GEN-G09'], 1.5, [A(40), B(30)]],
    ['HOM-CONT-3PC', 'Storage Container Set (3 pcs)', 650, '240', ['GEN-G10'], 2, [A(60), B(30)]],
    ['HOM-DINNER-18PC', 'Dinner Set (18 pcs)', 6200, '1650', ['GEN-G11'], 0.5, [A(20)]],
    ['HOM-BOTTLE-1L', 'Steel Water Bottle 1 L', 380, '260', ['GEN-G12'], 2.5, [A(80), B(40)]],
  ] },
};

export const SKUS: SkuDef[] = (Object.keys(ROWS) as Category[]).flatMap((category) =>
  ROWS[category].rows.map(([code, name, unitWeightG, unitCost, homes, velocity, lots, tracked], index) => {
    const digits = `29${CATEGORY_DIGIT[category]}0${String(index + 1).padStart(2, '0')}${String(code.length).padStart(2, '0')}0001`.slice(0, 12);
    return {
      code, name, category, unitWeightG, unitCost, homes, velocity, lots,
      tracked: tracked ?? ROWS[category].tracked,
      requiredCapabilities: ROWS[category].capabilities,
      barcode: `${digits}${ean13CheckDigit(digits)}`,
    };
  }),
);

export const skuByCode = (code: string): SkuDef => {
  const sku = SKUS.find((candidate) => candidate.code === code);
  if (!sku) throw new Error(`Unknown fixture SKU ${code}`);
  return sku;
};

export const locationByCode = (code: string): LocationDef => {
  const location = LOCATIONS.find((candidate) => candidate.code === code);
  if (!location) throw new Error(`Unknown fixture location ${code}`);
  return location;
};

/**
 * Batch code of a lot: the SKU's short code, the wave and the position, e.g. `GRO04-A1`. Upper-case
 * letters, digits and `-` only (the batch-code rule). Untracked SKUs have no batch.
 */
export function batchCode(sku: SkuDef, lot: LotPlan): string | null {
  if (!sku.tracked) return null;
  const index = SKUS.filter((candidate) => candidate.category === sku.category).indexOf(sku) + 1;
  const sameWave = sku.lots.filter((candidate) => candidate.wave === lot.wave);
  return `${sku.category}${String(index).padStart(2, '0')}-${lot.wave}${sameWave.indexOf(lot) + 1}`;
}

/** Pick-face share of a received lot when a SKU has two homes (logical pick face first). */
export const PICK_FACE_SHARE = 0.4;

/** Split of a quantity between a SKU's homes: one home takes everything. */
export function splitAcrossHomes(sku: SkuDef, quantity: number): { location: string; quantity: number }[] {
  if (sku.homes.length === 1) return [{ location: sku.homes[0]!, quantity }];
  const face = Math.round(quantity * PICK_FACE_SHARE);
  return [
    { location: sku.homes[0]!, quantity: face },
    { location: sku.homes[1]!, quantity: quantity - face },
  ].filter((part) => part.quantity > 0);
}
