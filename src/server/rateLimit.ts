/**
 * Penghitung percobaan di memori: setelah `max` percobaan, kunci yang sama harus menunggu sampai
 * `windowMs` sejak percobaan pertamanya. Hitungannya kosong lagi saat server dinyalakan ulang.
 */
export class AttemptLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Sisa waktu tunggu dalam milidetik; 0 berarti masih boleh mencoba. */
  waitMs(key: string, now = Date.now()): number {
    const entry = this.attempts.get(key);
    if (!entry || entry.resetAt <= now || entry.count < this.max) return 0;
    return entry.resetAt - now;
  }

  record(key: string, now = Date.now()): void {
    // Buang hitungan yang sudah kedaluwarsa supaya memori tidak terus bertambah.
    for (const [k, entry] of this.attempts) if (entry.resetAt <= now) this.attempts.delete(k);
    const entry = this.attempts.get(key);
    if (entry) entry.count += 1;
    else this.attempts.set(key, { count: 1, resetAt: now + this.windowMs });
  }

  clear(key: string): void {
    this.attempts.delete(key);
  }
}
