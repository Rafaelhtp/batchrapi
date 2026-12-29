/** Kesiapan toko sebelum bisa menerima pesanan, dibaca dari data sebenarnya. */
export interface StoreSetup {
  hasBankInfo: boolean;
  hasProduct: boolean;
  hasBatch: boolean;
}

export const SETUP_STEPS = [
  {
    id: 'rekening',
    title: 'Isi rekening toko',
    detail: 'Nomor ini tampil ke pembeli saat mereka mentransfer DP.',
    action: 'Isi Rekening',
    href: '/admin?profil=1',
  },
  {
    id: 'produk',
    title: 'Tambah produk',
    detail: 'Isi harga dan modal bahannya supaya untungnya bisa dihitung.',
    action: 'Tambah Produk',
    href: '/admin/products?tambah=1',
  },
  {
    id: 'po',
    title: 'Buka PO pertama',
    detail: 'Atur kuota, waktu tutup, dan jam ambilnya.',
    action: 'Buat PO',
    href: '/admin/batches?buat=1',
  },
] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number]['id'];

export function isSetupStepDone(setup: StoreSetup, id: SetupStepId): boolean {
  return { rekening: setup.hasBankInfo, produk: setup.hasProduct, po: setup.hasBatch }[id];
}

/** Langkah pertama yang belum selesai; null jika toko sudah siap. */
export function nextSetupStep(setup: StoreSetup): SetupStepId | null {
  return SETUP_STEPS.find((step) => !isSetupStepDone(setup, step.id))?.id ?? null;
}
