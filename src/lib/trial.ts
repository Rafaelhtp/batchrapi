/** Keadaan PO terakhir di dapur coba, dibaca dari data sebenarnya. */
export interface TrialStatus {
  batch: { id: number; name: string; status: string } | null;
  orders: number;
  /** Pesanan yang DP atau pelunasannya sudah diterima */
  paidOrders: number;
  samplesLoaded: boolean;
  pendingPayments: number;
  hasShoppingList: boolean;
  /** Pesanan yang baru dibayar setelah daftar belanja dibuat */
  unlistedOrders: number;
  soldItems: number;
  /** Laba bersih dari pesanan yang sudah dibayar; null jika modal bahan belum lengkap */
  profit: number | null;
}

export const TRIAL_STEPS = [
  { id: 'buat', name: 'Buat Open PO' },
  { id: 'terima', name: 'Terima pesanan' },
  { id: 'bayar', name: 'Periksa pembayaran' },
  { id: 'bahan', name: 'Hitung bahan' },
  { id: 'laba', name: 'Lihat laba' },
] as const;

export type TrialStepId = (typeof TRIAL_STEPS)[number]['id'];

/** Langkah yang sudah selesai. "Lihat laba" adalah tujuan akhir, jadi tidak pernah ditandai selesai. */
export function finishedSteps(s: TrialStatus): Record<TrialStepId, boolean> {
  // Selama PO masih buka, tunggu pesanan contoh supaya ada bukti transfer yang bisa diperiksa.
  const received = s.paidOrders > 0 && (s.samplesLoaded || s.batch?.status !== 'open');
  return {
    buat: s.batch !== null,
    terima: received,
    bayar: received && s.pendingPayments === 0,
    bahan: s.hasShoppingList,
    laba: false,
  };
}

export function currentStep(s: TrialStatus): TrialStepId {
  const done = finishedSteps(s);
  return TRIAL_STEPS.find((step) => !done[step.id])!.id;
}
