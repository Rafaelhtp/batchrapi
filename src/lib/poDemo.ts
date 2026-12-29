/*
 * PO contoh di beranda. Satu data dipakai oleh kelima langkah, jadi perubahan di satu
 * langkah terbawa ke langkah berikutnya. Aturannya meniru server:
 * - pesanan ditolak kalau melebihi sisa kuota
 * - DP yang lewat batas waktu membatalkan pesanan dan mengembalikan kuotanya
 * - daftar belanja dan laba hanya menghitung pesanan yang DP-nya sudah masuk
 * - pesanan harus lunas sebelum diserahkan
 */

export type DemoStatus = 'pending' | 'dp' | 'paid' | 'picked' | 'cancelled';

export interface DemoOrder {
  id: number;
  name: string;
  channel: 'web' | 'whatsapp';
  qty: number;
  /** Jam pesanan dibuat, dihitung sejak PO dibuka */
  hour: number;
  status: DemoStatus;
  code: string;
}

export interface DemoState {
  price: number;
  operatingCost: number;
  quota: number;
  hour: number;
  orders: DemoOrder[];
  stock: number[];
  /** Hasil tindakan terakhir, ditampilkan di langkah yang bersangkutan */
  notice: { step: 'terima' | 'tagih' | 'serahkan'; text: string; ok: boolean } | null;
}

export const DP_HOURS = 24;
export const DP_RATIO = 0.5;
/** Kuota selalu kelipatan 8 supaya pas dengan kisi foto */
export const QUOTA_STEP = 8;

/** Takaran untuk satu box dimsum */
export const RECIPE = [
  { name: 'Ayam giling', unit: 'gram', per: 200, price: 55, stockStep: 500 },
  { name: 'Udang', unit: 'gram', per: 50, price: 110, stockStep: 100 },
  { name: 'Kulit dimsum', unit: 'lembar', per: 10, price: 250, stockStep: 50 },
  { name: 'Wortel', unit: 'gram', per: 30, price: 15, stockStep: 100 },
  { name: 'Box kemasan', unit: 'buah', per: 1, price: 1500, stockStep: 5 },
];
export const UNIT_COST = RECIPE.reduce((sum, r) => sum + r.per * r.price, 0);

const WHATSAPP_NAMES = ['Ibu Ratna', 'Mas Joko', 'Tante Lina', 'Bu Wati', 'Kak Dewi'];
const CODES = ['K7M2P9', 'H9T5W2', 'X6D3Q8', 'R4N8V3', 'P8J4L6', 'M2F7C4', 'T5G9K2', 'W3H6N7'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function codeFor(id: number): string {
  if (id <= CODES.length) return CODES[id - 1];
  let n = id * 7919;
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[n % CODE_CHARS.length];
    n = Math.floor(n / 3) + id * (i + 11);
  }
  return code;
}

const order = (id: number, o: Omit<DemoOrder, 'id' | 'code'>): DemoOrder => ({ ...o, id, code: codeFor(id) });

export const INITIAL_DEMO: DemoState = {
  price: 42000,
  operatingCost: 180000,
  quota: 40,
  hour: 8,
  orders: [
    order(1, { name: 'Nadia', channel: 'web', qty: 6, hour: 0, status: 'dp' }),
    order(2, { name: 'Pak Budi', channel: 'whatsapp', qty: 8, hour: 2, status: 'pending' }),
    order(3, { name: 'Andi', channel: 'web', qty: 4, hour: 5, status: 'paid' }),
  ],
  stock: [1500, 300, 50, 1000, 15],
  notice: null,
};

export type DemoAction =
  | { type: 'price' | 'operatingCost' | 'quota'; value: number }
  | { type: 'order'; channel: DemoOrder['channel']; qty: number }
  | { type: 'pay'; id: number }
  | { type: 'advance'; hours: number }
  | { type: 'stock'; index: number; delta: number }
  | { type: 'pickup'; code: string }
  | { type: 'reset' };

const isConfirmed = (o: DemoOrder) => o.status === 'dp' || o.status === 'paid' || o.status === 'picked';

export function paidAmount(o: DemoOrder, price: number): number {
  if (o.status === 'dp') return o.qty * price * DP_RATIO;
  return o.status === 'paid' || o.status === 'picked' ? o.qty * price : 0;
}

export function profitAt(state: DemoState, sold: number): number {
  return sold * (state.price - UNIT_COST) - state.operatingCost;
}

/** Jumlah terjual supaya tidak rugi, atau null kalau tidak tercapai walau kuota habis */
export function breakEven(state: DemoState): number | null {
  const margin = state.price - UNIT_COST;
  if (margin <= 0) return null;
  const items = Math.ceil(state.operatingCost / margin);
  return items <= state.quota ? items : null;
}

export function summarize(state: DemoState) {
  const active = state.orders.filter((o) => o.status !== 'cancelled');
  const booked = active.reduce((sum, o) => sum + o.qty, 0);
  const confirmed = active.filter(isConfirmed).reduce((sum, o) => sum + o.qty, 0);
  const moneyIn = active.reduce((sum, o) => sum + paidAmount(o, state.price), 0);
  return { booked, remaining: state.quota - booked, confirmed, moneyIn, profit: profitAt(state, confirmed) };
}

export function shoppingRows(state: DemoState) {
  const { confirmed } = summarize(state);
  return RECIPE.map((r, i) => {
    const need = r.per * confirmed;
    const buy = Math.max(0, need - state.stock[i]);
    return { ...r, need, stock: state.stock[i], buy, cost: buy * r.price };
  });
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case 'price':
    case 'operatingCost':
      return { ...state, [action.type]: action.value };

    case 'quota': {
      const min = Math.ceil(summarize(state).booked / QUOTA_STEP) * QUOTA_STEP;
      return { ...state, quota: Math.max(action.value, min) };
    }

    case 'order': {
      const { remaining } = summarize(state);
      if (action.qty > remaining) {
        const text =
          remaining === 0
            ? 'Kuota habis, jadi pesanan baru ditolak.'
            : `Pesanan ${action.qty} box ditolak karena kuota tinggal ${remaining}.`;
        return { ...state, notice: { step: 'terima', ok: false, text } };
      }
      const id = state.orders.length + 1;
      const waCount = state.orders.filter((o) => o.channel === 'whatsapp').length;
      const name =
        action.channel === 'web' ? 'Anda' : WHATSAPP_NAMES[(waCount - 1) % WHATSAPP_NAMES.length];
      const next = order(id, { name, channel: action.channel, qty: action.qty, hour: state.hour, status: 'pending' });
      const text = `${name}: ${action.qty} box${action.channel === 'whatsapp' ? ' lewat WhatsApp' : ''}. Kuota langsung berkurang.`;
      return { ...state, orders: [...state.orders, next], notice: { step: 'terima', ok: true, text } };
    }

    case 'pay': {
      const target = state.orders.find((o) => o.id === action.id);
      if (!target || (target.status !== 'pending' && target.status !== 'dp')) return state;
      const status: DemoStatus = target.status === 'pending' ? 'dp' : 'paid';
      return {
        ...state,
        orders: state.orders.map((o) => (o.id === action.id ? { ...o, status } : o)),
        notice: {
          step: 'tagih',
          ok: true,
          text: status === 'dp' ? `DP ${target.name} tercatat.` : `Pesanan ${target.name} lunas.`,
        },
      };
    }

    case 'advance': {
      const hour = state.hour + action.hours;
      const late = state.orders.filter((o) => o.status === 'pending' && hour - o.hour >= DP_HOURS);
      const freed = late.reduce((sum, o) => sum + o.qty, 0);
      return {
        ...state,
        hour,
        orders: state.orders.map((o) => (late.includes(o) ? { ...o, status: 'cancelled' } : o)),
        notice: {
          step: 'tagih',
          ok: late.length === 0,
          text: late.length
            ? `Pesanan ${late.map((o) => o.name).join(', ')} batal otomatis. ${freed} box kembali ke kuota.`
            : `${action.hours} jam berlalu, belum ada yang lewat batas.`,
        },
      };
    }

    case 'stock':
      return {
        ...state,
        stock: state.stock.map((s, i) =>
          i === action.index ? Math.max(0, s + action.delta * RECIPE[i].stockStep) : s,
        ),
      };

    case 'pickup': {
      const notice = (ok: boolean, text: string) => ({ step: 'serahkan' as const, ok, text });
      const target = state.orders.find((o) => o.code === action.code.trim().toUpperCase());
      if (!target || target.status === 'cancelled') {
        return { ...state, notice: notice(false, 'Kode tidak ditemukan di PO ini.') };
      }
      if (target.status === 'picked') {
        return { ...state, notice: notice(false, `Pesanan ${target.name} sudah diambil sebelumnya.`) };
      }
      if (target.status !== 'paid') {
        const due = target.qty * state.price - paidAmount(target, state.price);
        return {
          ...state,
          notice: notice(false, `Pesanan ${target.name} belum lunas, sisa Rp ${due.toLocaleString('id-ID')}.`),
        };
      }
      return {
        ...state,
        orders: state.orders.map((o) => (o === target ? { ...o, status: 'picked' } : o)),
        notice: notice(true, `Cocok. Serahkan ${target.qty} box ke ${target.name}.`),
      };
    }

    case 'reset':
      return INITIAL_DEMO;
  }
}
