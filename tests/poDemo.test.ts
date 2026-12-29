import { describe, expect, it } from 'vitest';
import {
  breakEven,
  demoReducer,
  INITIAL_DEMO,
  profitAt,
  shoppingRows,
  summarize,
  UNIT_COST,
  type DemoAction,
} from '../src/lib/poDemo';

const run = (...actions: DemoAction[]) => actions.reduce(demoReducer, INITIAL_DEMO);

describe('PO contoh di beranda', () => {
  it('titik balik modal adalah jumlah terkecil yang tidak rugi', () => {
    const items = breakEven(INITIAL_DEMO)!;
    expect(profitAt(INITIAL_DEMO, items)).toBeGreaterThanOrEqual(0);
    expect(profitAt(INITIAL_DEMO, items - 1)).toBeLessThan(0);
    expect(breakEven(run({ type: 'price', value: UNIT_COST }))).toBeNull();
  });

  it('menolak pesanan yang melebihi sisa kuota', () => {
    const { remaining } = summarize(INITIAL_DEMO);
    const rejected = run({ type: 'order', channel: 'web', qty: remaining + 1 });
    expect(rejected.orders).toHaveLength(INITIAL_DEMO.orders.length);
    expect(rejected.notice?.ok).toBe(false);
    expect(summarize(run({ type: 'order', channel: 'web', qty: remaining })).remaining).toBe(0);
  });

  it('kuota tidak bisa lebih kecil dari yang sudah dipesan', () => {
    const state = run({ type: 'quota', value: 8 });
    expect(summarize(state).remaining).toBeGreaterThanOrEqual(0);
    expect(state.quota % 8).toBe(0);
  });

  it('DP yang telat membatalkan pesanan dan mengembalikan kuota', () => {
    const before = summarize(INITIAL_DEMO).booked;
    const state = run({ type: 'advance', hours: 18 });
    expect(state.orders[1].status).toBe('cancelled');
    expect(summarize(state).booked).toBe(before - 8);
    const paidInTime = run({ type: 'pay', id: 2 }, { type: 'advance', hours: 48 });
    expect(paidInTime.orders[1].status).toBe('dp');
  });

  it('daftar belanja hanya menghitung pesanan yang DP-nya masuk', () => {
    expect(shoppingRows(INITIAL_DEMO)[0].need).toBe(10 * 200);
    expect(shoppingRows(run({ type: 'pay', id: 2 }))[0].need).toBe(18 * 200);
  });

  it('pesanan harus lunas sebelum diserahkan', () => {
    const [nadia, budi, andi] = INITIAL_DEMO.orders;
    expect(run({ type: 'pickup', code: nadia.code }).orders[0].status).toBe('dp');
    expect(run({ type: 'pickup', code: budi.code }).notice?.ok).toBe(false);
    const done = run({ type: 'pickup', code: andi.code.toLowerCase() });
    expect(done.orders[2].status).toBe('picked');
    expect(demoReducer(done, { type: 'pickup', code: andi.code }).notice?.ok).toBe(false);
  });

  it('kode ambil tetap unik walau pesanannya banyak', () => {
    let state = demoReducer(INITIAL_DEMO, { type: 'price', value: 42000 });
    for (let i = 0; i < 60; i++) {
      state = demoReducer(state, { type: 'order', channel: 'whatsapp', qty: 1 });
      state = demoReducer(state, { type: 'advance', hours: 24 });
    }
    const codes = state.orders.map((o) => o.code);
    expect(codes).toHaveLength(63);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
