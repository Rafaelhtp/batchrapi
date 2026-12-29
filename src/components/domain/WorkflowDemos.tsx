import { useEffect, useRef, useState, type Dispatch, type PointerEvent, type ReactNode } from 'react';
import { Check, Clock, MessageCircle, Minus, Plus, ScanLine } from 'lucide-react';
import {
  breakEven,
  DP_HOURS,
  DP_RATIO,
  paidAmount,
  profitAt,
  QUOTA_STEP,
  shoppingRows,
  summarize,
  UNIT_COST,
  type DemoAction,
  type DemoOrder,
  type DemoState,
  type DemoStatus,
} from '../../lib/poDemo';
import { cn, formatRupiah } from '../../lib/utils';
import { Button, Input, Label } from '../ui/primitives';

const PRODUCT_IMAGE = '/src/assets/images/product_dimsum_ayam_1798212771810.jpg';
const IMAGE_RATIO = 1200 / 896;

export interface DemoProps {
  state: DemoState;
  dispatch: Dispatch<DemoAction>;
}

const STATUS: Record<DemoStatus, { label: string; textClass: string }> = {
  pending: { label: 'Menunggu DP', textClass: 'text-amber-700' },
  dp: { label: 'DP masuk', textClass: 'text-sky-700' },
  paid: { label: 'Lunas', textClass: 'text-emerald-700' },
  picked: { label: 'Sudah diambil', textClass: 'text-stone-600' },
  cancelled: { label: 'Batal', textClass: 'text-red-700' },
};

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Angka yang berjalan ke nilai barunya, bukan langsung melompat. */
export function CountUp({ value, format = String }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    const from = current.current;
    if (from === value) return;
    if (prefersReducedMotion()) {
      current.current = value;
      setShown(value);
      return;
    }
    const startedAt = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, Math.max(0, (now - startedAt) / 450));
      current.current = t === 1 ? value : Math.round(from + (value - from) * (1 - (1 - t) ** 3));
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <>{format(shown)}</>;
}

function Notice({ state, step, fallback }: { state: DemoState; step: string; fallback: string }) {
  const notice = state.notice?.step === step ? state.notice : null;
  return (
    <p
      aria-live="polite"
      className={cn('text-sm min-h-10', notice && !notice.ok ? 'text-warn-ink font-semibold' : 'text-stone-600')}
    >
      {notice?.text ?? fallback}
    </p>
  );
}

function Slider({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-sm text-stone-600">
      <span className="flex items-center justify-between gap-2 mb-2">
        {label}
        <b className="font-semibold tabular-nums text-stone-900 whitespace-nowrap">{display}</b>
      </span>
      <input
        type="range"
        className="w-full h-6 cursor-pointer"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Phone({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="w-full max-w-68 mx-auto rounded-[2.2rem] bg-stone-950 p-2 shadow-xl shadow-forest/15">
      <div className="rounded-[1.75rem] bg-white overflow-hidden min-h-96 flex flex-col">
        <div className="px-5 pt-4 pb-3 text-xs font-semibold text-stone-600 text-center">{title}</div>
        <div className="flex-1 flex flex-col px-4 pb-5">{children}</div>
      </div>
    </div>
  );
}

/* ───────────── 1. Hitung ───────────── */

function ProfitChart({ state, sold, onSold }: { state: DemoState; sold: number; onSold: (n: number) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const height = 224;
  const pad = { top: 26, bottom: 44 };
  const top = Math.max(profitAt(state, state.quota), 100000);
  const bottom = Math.min(profitAt(state, state.quota), -state.operatingCost, -50000);
  const x = (n: number) => 8 + (n / state.quota) * (width - 16);
  const y = (rp: number) => pad.top + ((top - rp) / (top - bottom)) * (height - pad.top - pad.bottom);
  const even = breakEven(state);
  const evenExact = even === null ? null : state.operatingCost / (state.price - UNIT_COST);
  const start = { x: x(0), y: y(profitAt(state, 0)) };
  const end = { x: x(state.quota), y: y(profitAt(state, state.quota)) };
  const zero = y(0);
  // Kanan-bawah titik selalu kosong; kalau mepet tepi, pindah ke kiri-atas
  const labelFits = evenExact !== null && x(evenExact) < width - 140;

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== 'mouse' && e.type === 'pointermove' && !e.buttons) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const n = Math.round(((e.clientX - rect.left - 8) / (rect.width - 16)) * state.quota);
    onSold(Math.min(state.quota, Math.max(0, n)));
  };

  return (
    <div ref={box}>
      <svg
        width={width}
        height={height}
        className="block touch-pan-y cursor-crosshair"
        role="img"
        aria-label={
          even === null
            ? 'Grafik laba: dengan angka ini PO tetap rugi walau kuota habis'
            : `Grafik laba: balik modal setelah ${even} box terjual`
        }
        onPointerMove={pick}
        onPointerDown={pick}
      >
        {evenExact === null ? (
          <polygon
            points={`${start.x},${zero} ${start.x},${start.y} ${end.x},${end.y} ${end.x},${zero}`}
            className="fill-red-100"
          />
        ) : (
          <>
            <polygon points={`${start.x},${zero} ${start.x},${start.y} ${x(evenExact)},${zero}`} className="fill-red-100" />
            <polygon points={`${x(evenExact)},${zero} ${end.x},${end.y} ${end.x},${zero}`} className="fill-leaf-100" />
          </>
        )}
        <line x1={0} x2={width} y1={zero} y2={zero} className="stroke-stone-300" />
        <line {...{ x1: start.x, y1: start.y, x2: end.x, y2: end.y }} strokeWidth={2.5} strokeLinecap="round" className="stroke-primary" />
        {evenExact !== null && (
          <>
            <circle cx={x(evenExact)} cy={zero} r={5} strokeWidth={2} className="fill-white stroke-primary" />
            <text
              x={labelFits ? x(evenExact) + 2 : x(evenExact) - 2}
              y={labelFits ? zero + 20 : zero - 14}
              textAnchor={labelFits ? 'start' : 'end'}
              className="fill-stone-700 text-[13px] font-semibold"
            >
              Balik modal: {even} box
            </text>
          </>
        )}
        <line x1={x(sold)} x2={x(sold)} y1={pad.top - 12} y2={height - pad.bottom} strokeDasharray="3 4" className="stroke-stone-400" />
        <circle cx={x(sold)} cy={y(profitAt(state, sold))} r={7} strokeWidth={2.5} className="fill-primary stroke-white" />
        <text x={8} y={height - 6} className="fill-stone-600 text-[13px]">
          0 box
        </text>
        <text x={width - 8} y={height - 6} textAnchor="end" className="fill-stone-600 text-[13px]">
          {state.quota} box terjual
        </text>
      </svg>
    </div>
  );
}

export function ProfitDemo({ state, dispatch }: DemoProps) {
  const [wanted, setSold] = useState(24);
  const sold = Math.min(wanted, state.quota);
  const profit = profitAt(state, sold);
  const even = breakEven(state);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <p className="text-sm text-stone-600">
          Kalau terjual <b className="text-stone-950 tabular-nums">{sold} box</b>
          <b
            className={cn('block text-4xl leading-tight font-bold tabular-nums', profit < 0 ? 'text-red-700' : 'text-primary')}
            data-sim-profit
          >
            {profit < 0 ? 'Rugi ' : 'Laba '}
            {formatRupiah(Math.abs(profit))}
          </b>
        </p>
        <p className="text-sm text-stone-600 sm:max-w-64 sm:text-right text-balance">
          {even === null ? 'Tetap rugi walau kuota habis. Naikkan harga atau kuotanya.' : 'Geser di atas grafik untuk melihat jumlah lain.'}
        </p>
      </div>
      <ProfitChart state={state} sold={sold} onSold={setSold} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 border-t border-stone-200 pt-5">
        <Slider label="Terjual" display={`${sold} box`} min={0} max={state.quota} step={1} value={sold} onChange={setSold} />
        <Slider label="Harga jual per box" display={formatRupiah(state.price)} min={20000} max={65000} step={1000} value={state.price} onChange={(value) => dispatch({ type: 'price', value })} />
        <Slider label="Kuota PO" display={`${state.quota} box`} min={QUOTA_STEP} max={40} step={QUOTA_STEP} value={state.quota} onChange={(value) => dispatch({ type: 'quota', value })} />
        <Slider label="Gas, upah, bensin" display={formatRupiah(state.operatingCost)} min={0} max={600000} step={10000} value={state.operatingCost} onChange={(value) => dispatch({ type: 'operatingCost', value })} />
      </div>
      <p className="text-sm text-stone-600">
        Modal bahan <b className="text-stone-900 tabular-nums">{formatRupiah(UNIT_COST)}</b> per box, dihitung dari resepnya.
      </p>
    </div>
  );
}

/* ───────────── 2. Terima ───────────── */

function tileStyle(i: number, quota: number) {
  // Foto selebar kisi; kelebihan tingginya dibagi rata ke atas dan bawah
  const imageRows = QUOTA_STEP / IMAGE_RATIO;
  const col = i % QUOTA_STEP;
  const row = Math.floor(i / QUOTA_STEP) + (imageRows - quota / QUOTA_STEP) / 2;
  return {
    backgroundImage: `url(${PRODUCT_IMAGE})`,
    backgroundSize: `${QUOTA_STEP * 100}% ${imageRows * 100}%`,
    backgroundPosition: `${(col / (QUOTA_STEP - 1)) * 100}% ${(row / (imageRows - 1)) * 100}%`,
  };
}

function QuotaTiles({ state }: { state: DemoState }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const owners = state.orders.filter((o) => o.status !== 'cancelled').flatMap((o) => Array<DemoOrder>(o.qty).fill(o));
  const { booked } = summarize(state);
  const active = owners.find((o) => o.id === hovered);

  return (
    <div className="space-y-2" onPointerLeave={() => setHovered(null)}>
      <div className="grid grid-cols-8 gap-1" role="img" aria-label={`${booked} dari ${state.quota} box sudah dipesan`}>
        {Array.from({ length: state.quota }, (_, i) => {
          const owner = owners[i];
          return (
            <span
              key={i}
              className="relative aspect-square rounded-[5px] bg-leaf-100 overflow-hidden"
              onPointerEnter={() => setHovered(owner?.id ?? null)}
              onPointerDown={() => setHovered(owner?.id ?? null)}
            >
              <span
                style={{ ...tileStyle(i, state.quota), transitionDelay: owner ? `${(i % QUOTA_STEP) * 25}ms` : undefined }}
                className={cn(
                  'absolute inset-0 transition-[opacity,scale] duration-300 motion-reduce:transition-none',
                  !owner
                    ? 'opacity-0 scale-50'
                    : active && active.id !== owner.id
                      ? 'opacity-25'
                      : owner.status === 'pending'
                        ? 'opacity-60'
                        : 'opacity-100',
                )}
              />
            </span>
          );
        })}
      </div>
      <p className="text-xs text-stone-600">
        {active
          ? `${active.name}, ${active.qty} box, ${STATUS[active.status].label}`
          : 'Satu petak, satu box. Petak pudar masih menunggu DP.'}
      </p>
    </div>
  );
}

function BuyerPhone({ state, dispatch }: DemoProps) {
  const [qty, setQty] = useState(2);
  const [sentId, setSentId] = useState<number | null>(null);
  const { remaining } = summarize(state);
  const sent = state.orders.find((o) => o.id === sentId);

  return (
    <Phone title="HP pembeli">
      <img src={PRODUCT_IMAGE} alt="" className="w-full aspect-[16/10] object-cover rounded-2xl" />
      <div className="mt-3">
        <b className="block text-base text-stone-950">Dimsum ayam</b>
        <span className="text-sm text-stone-600 tabular-nums">{formatRupiah(state.price)} per box</span>
      </div>
      {sent && sent.status !== 'cancelled' ? (
        <div className="mt-auto pt-4 space-y-3">
          <p className="text-sm text-stone-700 leading-snug">
            <Check className="inline w-4 h-4 text-primary mr-1 -mt-0.5" aria-hidden="true" />
            {sent.qty} box dipesan.{' '}
            {sent.status === 'pending'
              ? `Bayar DP ${formatRupiah(sent.qty * state.price * DP_RATIO)} dalam ${DP_HOURS} jam.`
              : `${STATUS[sent.status].label}.`}
          </p>
          <Button size="sm" variant="outline" className="w-full" onClick={() => setSentId(null)}>
            Pesan lagi
          </Button>
        </div>
      ) : (
        <div className="mt-auto pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <Button size="sm" variant="outline" className="w-9 px-0" aria-label="Kurangi" disabled={qty <= 1} onClick={() => setQty(qty - 1)}>
              <Minus className="w-4 h-4" />
            </Button>
            <span className="text-lg font-bold tabular-nums text-stone-950">{qty} box</span>
            <Button size="sm" variant="outline" className="w-9 px-0" aria-label="Tambah" disabled={qty >= 12} onClick={() => setQty(qty + 1)}>
              <Plus className="w-4 h-4" />
            </Button>
          </div>
          <Button
            className="w-full px-2"
            data-demo-order
            onClick={() => {
              if (qty <= remaining) setSentId(state.orders.length + 1);
              dispatch({ type: 'order', channel: 'web', qty });
            }}
          >
            Pesan, {formatRupiah(qty * state.price)}
          </Button>
        </div>
      )}
    </Phone>
  );
}

export function QuotaDemo({ state, dispatch }: DemoProps) {
  const { remaining } = summarize(state);
  return (
    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_17rem] gap-8 md:gap-10 items-center">
      <div className="space-y-4">
        <p className="text-sm text-stone-600">
          <b className="text-4xl leading-none font-bold tabular-nums text-stone-950 mr-2" data-demo-quota>
            <CountUp value={remaining} />
          </b>
          box tersisa dari {state.quota}
        </p>
        <QuotaTiles state={state} />
        <Notice state={state} step="terima" fallback="Pesan dari HP pembeli, atau tambahkan pesanan yang masuk lewat WhatsApp." />
        <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'order', channel: 'whatsapp', qty: 5 })}>
          <MessageCircle className="w-4 h-4 text-emerald-600" />
          Tambah 5 box dari WhatsApp
        </Button>
      </div>
      {/* Setelah reset, HP kembali ke tampilan awal */}
      <BuyerPhone key={state.orders.length < 4 ? 'awal' : 'jalan'} state={state} dispatch={dispatch} />
    </div>
  );
}

/* ───────────── 3. Tagih ───────────── */

export function PaymentDemo({ state, dispatch }: DemoProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-stone-600">
          <Clock className="inline w-4 h-4 mr-1.5 -mt-0.5" aria-hidden="true" />
          Jam ke-
          <b className="text-stone-950 tabular-nums">
            <CountUp value={state.hour} />
          </b>{' '}
          sejak PO dibuka
        </p>
        <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'advance', hours: 6 })}>
          Majukan 6 jam
        </Button>
      </div>
      <ul className="divide-y divide-stone-100 border-y border-stone-200 max-h-[26rem] overflow-y-auto">
        {state.orders.map((o) => {
          const left = DP_HOURS - (state.hour - o.hour);
          const urgent = left <= 6;
          return (
            <li key={o.id} className="py-3.5 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_11rem_12.5rem] items-center gap-x-5 gap-y-2">
              <div className={cn('text-sm', o.status === 'cancelled' && 'text-stone-500 line-through')}>
                <b className={o.status === 'cancelled' ? 'font-semibold' : 'text-stone-950'}>{o.name}</b>
                <span className="block text-stone-600 tabular-nums">
                  {o.qty} box, {formatRupiah(o.qty * state.price)}
                </span>
              </div>
              <div className="row-start-2 col-span-2 sm:row-auto sm:col-span-1">
                {o.status === 'pending' ? (
                  <div className="space-y-1.5">
                    <span className={cn('text-xs font-semibold tabular-nums', urgent ? 'text-warn-ink' : 'text-stone-700')}>
                      Sisa {left} jam untuk DP
                    </span>
                    <span className={cn('block h-1.5 rounded-full overflow-hidden', urgent ? 'bg-warn/20' : 'bg-leaf-100')}>
                      <span
                        className={cn('block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none', urgent ? 'bg-warn' : 'bg-primary')}
                        style={{ width: `${(left / DP_HOURS) * 100}%` }}
                      />
                    </span>
                  </div>
                ) : (
                  <span className={cn('status-pill', STATUS[o.status].textClass)}>{STATUS[o.status].label}</span>
                )}
              </div>
              <div className="text-right min-h-9">
                {(o.status === 'pending' || o.status === 'dp') && (
                  <Button size="sm" variant={o.status === 'pending' ? 'primary' : 'outline'} onClick={() => dispatch({ type: 'pay', id: o.id })}>
                    {o.status === 'pending' ? 'DP Diterima' : 'Pelunasan Diterima'}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Notice state={state} step="tagih" fallback="Catat DP yang masuk, atau majukan waktu dan lihat pesanan yang telat." />
    </div>
  );
}

/* ───────────── 4. Belanja ───────────── */

export function ShoppingDemo({ state, dispatch }: DemoProps) {
  const rows = shoppingRows(state);
  const { confirmed } = summarize(state);
  const num = (n: number) => n.toLocaleString('id-ID');

  return (
    <div className="space-y-5">
      <p className="text-sm text-stone-600">
        Untuk <b className="text-stone-950 tabular-nums">{confirmed} box</b> yang DP-nya sudah masuk. Ubah stok dapurnya dan
        lihat yang perlu dibeli.
      </p>
      <ul className="divide-y divide-stone-100 border-y border-stone-200">
        {rows.map((r, i) => {
          const covered = r.need === 0 ? 100 : Math.min(100, (r.stock / r.need) * 100);
          return (
            <li key={r.name} className="py-3 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_10rem_8rem] items-center gap-x-6 gap-y-1">
              <div className="col-span-2 sm:col-span-1 space-y-1.5">
                <div className="text-sm flex justify-between gap-3">
                  <b className="text-stone-950 font-semibold">{r.name}</b>
                  <span className="text-stone-600 tabular-nums whitespace-nowrap">
                    perlu <CountUp value={r.need} format={num} /> {r.unit}
                  </span>
                </div>
                <div className={cn('h-1.5 rounded-full overflow-hidden', r.buy > 0 ? 'bg-warn/20' : 'bg-leaf-100')}>
                  <div
                    className={cn('h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none', r.buy > 0 ? 'bg-warn' : 'bg-primary')}
                    style={{ width: `${covered}%` }}
                  />
                </div>
              </div>
              <div className="order-last sm:order-none flex items-center justify-end gap-1.5">
                <Button size="sm" variant="ghost" className="w-9 px-0" aria-label={`Kurangi stok ${r.name}`} disabled={r.stock === 0} onClick={() => dispatch({ type: 'stock', index: i, delta: -1 })}>
                  <Minus className="w-4 h-4" />
                </Button>
                <span className="w-16 text-center text-sm tabular-nums text-stone-700">
                  <span className="sr-only">Stok </span>
                  {num(r.stock)}
                </span>
                <Button size="sm" variant="ghost" className="w-9 px-0" aria-label={`Tambah stok ${r.name}`} onClick={() => dispatch({ type: 'stock', index: i, delta: 1 })}>
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
              <div className="sm:text-right text-sm tabular-nums">
                {r.buy > 0 ? (
                  <b className="text-stone-950">
                    Beli {num(r.buy)} {r.unit}
                  </b>
                ) : (
                  <span className="text-stone-600">Stok cukup</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="flex items-baseline justify-between gap-3 text-sm text-stone-600">
        Perkiraan belanja
        <b className="text-3xl tabular-nums text-stone-950" data-demo-shopping>
          <CountUp value={rows.reduce((sum, r) => sum + r.cost, 0)} format={formatRupiah} />
        </b>
      </p>
    </div>
  );
}

/* ───────────── 5. Serahkan ───────────── */

export function PickupDemo({ state, dispatch }: DemoProps) {
  const orders = state.orders.filter((o) => o.status !== 'cancelled');
  const [chosenId, setChosenId] = useState(3);
  const [code, setCode] = useState('');
  const buyer = orders.find((o) => o.id === chosenId) ?? orders[0];
  const failed = state.notice?.step === 'serahkan' && !state.notice.ok;
  const due = buyer ? buyer.qty * state.price - paidAmount(buyer, state.price) : 0;

  return (
    <div className="grid grid-cols-1 md:grid-cols-[17rem_minmax(0,1fr)] gap-8 md:gap-10 items-center">
      {buyer && (
        <Phone title={`HP ${buyer.name}`}>
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
            <span className="text-sm text-stone-600">Kode ambil</span>
            <span className="text-4xl font-bold tracking-[0.12em] tabular-nums text-stone-950 mr-[-0.12em]">{buyer.code}</span>
            <span className="text-sm text-stone-600">{buyer.qty} box dimsum ayam</span>
            <span className={cn('status-pill mt-1', STATUS[buyer.status].textClass)}>{STATUS[buyer.status].label}</span>
          </div>
          <Button
            className="w-full px-2"
            disabled={buyer.status === 'picked'}
            onClick={() => {
              setCode(buyer.code);
              dispatch({ type: 'pickup', code: buyer.code });
            }}
          >
            <ScanLine className="w-4 h-4" />
            Tunjukkan ke penjual
          </Button>
        </Phone>
      )}
      <div className="space-y-5 min-w-0">
        <fieldset>
          <legend className="text-sm text-stone-600 mb-2">Siapa yang datang?</legend>
          <div className="flex flex-wrap gap-2">
            {orders.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={o.id === buyer?.id}
                onClick={() => setChosenId(o.id)}
                className={cn(
                  'h-9 px-3.5 rounded-full text-xs font-semibold border transition-colors',
                  o.id === buyer?.id
                    ? 'bg-primary border-primary text-white'
                    : 'bg-white border-stone-300 text-stone-800 hover:border-primary',
                )}
              >
                {o.name}
                {o.status === 'picked' && <Check className="inline w-3.5 h-3.5 ml-1 -mt-0.5" aria-label="sudah diambil" />}
              </button>
            ))}
          </div>
        </fieldset>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            dispatch({ type: 'pickup', code });
          }}
        >
          <Label htmlFor="demo-pickup">Layar penjual: masukkan kode</Label>
          <div className="flex gap-2">
            <Input
              id="demo-pickup"
              value={code}
              maxLength={6}
              autoComplete="off"
              placeholder="6 karakter"
              className="uppercase placeholder:normal-case max-w-60"
              onChange={(e) => setCode(e.target.value)}
            />
            <Button type="submit" disabled={code.trim().length !== 6}>
              Periksa
            </Button>
          </div>
        </form>
        <div className="space-y-3">
          <Notice state={state} step="serahkan" fallback="Coba juga pembeli yang belum lunas." />
          {failed && buyer && due > 0 && (
            <Button size="sm" variant="outline" onClick={() => dispatch({ type: 'pay', id: buyer.id })}>
              Catat {buyer.status === 'pending' ? 'DP' : 'pelunasan'}{' '}
              {formatRupiah(buyer.status === 'pending' ? buyer.qty * state.price * DP_RATIO : due)}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
