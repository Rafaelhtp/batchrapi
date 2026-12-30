import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(6, 'Password minimal 6 karakter').max(100),
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100),
  phone: z.string().trim().min(8, 'Nomor WhatsApp minimal 8 digit').max(25),
  role: z.enum(['buyer', 'admin']),
  storeName: z.string().trim().min(2).max(100).optional(),
  storeCity: z.string().trim().min(2).max(60).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
});

export const storeUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Nama toko minimal 2 karakter').max(100),
  city: z.string().trim().min(2, 'Kota minimal 2 karakter').max(60),
  description: z.string().trim().max(500).default(''),
  whatsapp: z.string().trim().min(8, 'Nomor WhatsApp minimal 8 digit').max(25),
  logoUrl: z.string().trim().max(500).optional().default(''),
  dpPercentage: z.number().int().min(10).max(90),
  bankInfo: z.string().trim().min(5, 'Info rekening wajib diisi').max(200),
});

export const ingredientSchema = z.object({
  name: z.string().trim().min(2, 'Nama bahan minimal 2 karakter').max(100),
  unit: z.string().trim().min(1, 'Satuan wajib diisi').max(30),
  currentStock: z.number().min(0, 'Stok tidak boleh negatif'),
  pack: z.object({
    qty: z.number().positive('Isi kemasan harus lebih dari 0'),
    unit: z.string().trim().min(1, 'Satuan kemasan wajib diisi').max(30),
    price: z.number().int('Harga kemasan harus bilangan bulat').min(0, 'Harga tidak boleh negatif'),
  }),
});

export const stockOpnameSchema = z.object({
  adjustments: z
    .array(
      z.object({
        ingredientId: z.number().int().positive(),
        currentStock: z.number().min(0),
      }),
    )
    .min(1, 'Minimal 1 bahan untuk diperbarui'),
});

const estimatedCostField = z
  .number()
  .int('Perkiraan modal harus bilangan bulat')
  .positive('Perkiraan modal harus lebih dari 0')
  .max(1_000_000_000, 'Perkiraan modal terlalu besar');

// Batas atas menangkap salah ketik, misalnya angka baru yang menempel di belakang angka lama.
const MAX_PRICE = 100_000_000;
const PRICE_TOO_HIGH = 'Harga terlalu besar. Periksa lagi jumlah nolnya (maksimal Rp 100.000.000).';

export const productSchema = z.object({
  name: z.string().trim().min(2, 'Nama produk minimal 2 karakter').max(120),
  description: z.string().trim().max(600).default(''),
  unit: z.string().trim().min(1, 'Satuan produk wajib diisi').max(40),
  price: z
    .number()
    .int('Harga harus bilangan bulat')
    .min(100, 'Harga minimal Rp 100')
    .max(MAX_PRICE, PRICE_TOO_HIGH),
  imageUrl: z.string().trim().max(500).optional().default(''),
  isActive: z.boolean().optional().default(true),
  recipe: z
    .object({
      yieldQty: z.number().positive('Hasil per resep harus lebih dari 0'),
      yieldUnit: z.string().trim().min(1, 'Satuan hasil resep wajib diisi').max(40),
      notes: z.string().trim().max(400).optional().default(''),
      ingredients: z.array(
        z.object({
          ingredientId: z.number().int().positive(),
          qty: z.number().positive('Jumlah bahan harus > 0'),
          unit: z.string().trim().min(1).max(30),
        }),
      ),
    })
    .nullable()
    .optional(),
  estimatedCost: estimatedCostField.nullable().optional(),
});

export const estimatedCostSchema = z.object({ estimatedCost: estimatedCostField });

const costField = z
  .number()
  .int('Biaya harus bilangan bulat')
  .min(0, 'Biaya tidak boleh negatif')
  .max(1_000_000_000, 'Biaya terlalu besar');

export const operatingCostsSchema = z.object({ utilities: costField, labor: costField, other: costField });

export const createBatchSchema = z.object({
  name: z.string().trim().min(3, 'Nama PO minimal 3 karakter').max(140),
  openAt: z.string().datetime({ offset: true }),
  closeAt: z.string().datetime({ offset: true }),
  pickupStart: z.string().datetime({ offset: true }),
  pickupEnd: z.string().datetime({ offset: true }),
  maxQuota: z.number().int().positive('Kuota maksimal harus > 0'),
  dpPercentage: z.number().int().min(10).max(90).default(50),
  dpDeadlineHours: z
    .number()
    .int('Batas waktu bayar harus bilangan bulat')
    .min(1, 'Batas waktu bayar minimal 1 jam')
    .max(168, 'Batas waktu bayar maksimal 168 jam (7 hari)')
    .default(24),
  notes: z.string().trim().max(600).optional().default(''),
  costs: operatingCostsSchema.optional().default({ utilities: 0, labor: 0, other: 0 }),
  products: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        priceOverride: z.number().int().min(0).max(MAX_PRICE, PRICE_TOO_HIGH).nullable().optional(),
        quota: z.number().int().positive('Kuota produk harus > 0'),
      }),
    )
    .min(1, 'Pilih minimal 1 produk untuk PO'),
  pickupSlots: z
    .array(
      z.object({
        startTime: z.string().datetime({ offset: true }),
        endTime: z.string().datetime({ offset: true }),
        capacity: z.number().int().positive('Kapasitas jam ambil harus > 0'),
      }),
    )
    .min(1, 'Tambahkan minimal 1 jam ambil'),
});

export const updateBatchStatusSchema = z.object({
  status: z.enum(['open', 'closed', 'production', 'done']),
});

/** Jam ambil dan harga tidak ikut diubah, karena pembeli sudah memesan berdasarkan keduanya. */
export const updateBatchSchema = z.object({
  name: z.string().trim().min(3, 'Nama PO minimal 3 karakter').max(140),
  closeAt: z.string().datetime({ offset: true }),
  maxQuota: z.number().int().positive('Kuota maksimal harus > 0'),
  dpPercentage: z.number().int().min(10).max(90),
  notes: z.string().trim().max(600).default(''),
  products: z
    .array(z.object({ batchProductId: z.number().int().positive(), quota: z.number().int().positive('Kuota produk harus > 0') }))
    .default([]),
});

const orderItemsField = z
  .array(
    z.object({
      batchProductId: z.number().int().positive(),
      qty: z.number().int().positive(),
    }),
  )
  .min(1, 'Minimal 1 produk dipesan');

export const checkoutSchema = z.object({
  batchId: z.number().int().positive(),
  pickupSlotId: z.number().int().positive(),
  paymentMode: z.enum(['dp', 'full']),
  items: orderItemsField,
  buyerNote: z.string().trim().max(400).optional().default(''),
  proofUrl: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

/** Menyeragamkan 0812..., 812..., dan +62 812-... menjadi 62812... */
const whatsappPhoneField = z
  .string()
  .trim()
  .regex(/^[0-9+\-\s().]+$/, 'Nomor WhatsApp hanya boleh berisi angka')
  .transform((raw) => raw.replace(/\D/g, '').replace(/^0+/, '62').replace(/^8/, '628'))
  .refine((digits) => /^\d{10,15}$/.test(digits), 'Nomor WhatsApp tidak valid. Contoh: 081234567890');

export const whatsappOrderSchema = z.object({
  customerName: z.string().trim().min(2, 'Nama pembeli minimal 2 karakter').max(100),
  customerPhone: whatsappPhoneField,
  pickupSlotId: z.number().int().positive('Pilih jam ambil'),
  items: orderItemsField,
  note: z.string().trim().max(400).optional().default(''),
  received: z.enum(['none', 'dp', 'full']).default('none'),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const recordPaymentSchema = z.object({ kind: z.enum(['dp', 'full']) });

export const submitPaymentSchema = z.object({
  type: z.enum(['dp', 'settlement']),
  amount: z.number().int().positive().optional(),
  proofUrl: z.string().trim().min(1, 'Bukti transfer wajib diunggah').max(500),
  note: z.string().trim().max(300).optional().default(''),
});

export const verifyPaymentSchema = z.object({
  decision: z.enum(['verified', 'rejected']),
  note: z.string().trim().max(300).optional().default(''),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(['ready', 'picked_up', 'cancelled']),
});

export const verifyPickupSchema = z.object({
  pickupCode: z.string().trim().length(6, 'Kode ambil harus 6 karakter'),
});

export const uploadImageSchema = z.object({
  dataUrl: z.string().min(20).max(6_500_000),
});
