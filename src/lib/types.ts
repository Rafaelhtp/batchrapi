import type { BreakEvenProgress, ProductCost } from './profit';

export type UserRole = 'buyer' | 'admin';
export type BatchStatus = 'open' | 'closed' | 'production' | 'done';
export type OrderStatus =
  | 'pending_payment'
  | 'dp_paid'
  | 'paid'
  | 'ready'
  | 'picked_up'
  | 'cancelled';
export type OrderSource = 'app' | 'whatsapp';
export type PaymentType = 'dp' | 'settlement';
export type PaymentStatus = 'pending' | 'verified' | 'rejected';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  phone: string;
  storeId: number | null;
  storeSlug: string | null;
  storeName: string | null;
  /** Pemilik dapur contoh dari mode coba */
  isTrial: boolean;
}

export interface StoreSummary {
  id: number;
  name: string;
  slug: string;
  city: string;
  description: string;
  whatsapp: string;
  logo_url: string;
  dp_percentage: number;
  bank_info?: string;
  open_batch_count?: number;
  product_count?: number;
}

export interface BatchProductItem {
  id: number;
  batch_id?: number;
  product_id: number;
  price_override?: number | null;
  quota: number;
  booked_qty: number;
  effective_price: number;
  base_price?: number;
  name: string;
  description?: string;
  unit: string;
  image_url: string;
  has_recipe?: number;
}

export interface PickupSlot {
  id: number;
  batch_id: number;
  start_time: string;
  end_time: string;
  capacity: number;
  booked_count: number;
}

export interface BatchListItem {
  id: number;
  store_id: number;
  name: string;
  open_at: string;
  close_at: string;
  pickup_start: string;
  pickup_end: string;
  max_quota: number;
  booked_quota: number;
  dp_percentage: number;
  status: BatchStatus;
  notes: string;
  store_name: string;
  store_slug: string;
  store_city: string;
  store_whatsapp?: string;
  store_bank_info?: string;
  store_description?: string;
  products?: BatchProductItem[];
  order_count?: number;
  revenue?: number;
  shopping_list_count?: number;
  cost_utilities?: number;
  cost_labor?: number;
  cost_other?: number;
  /** Batas waktu bayar sejak pesanan dibuat */
  dp_deadline_hours?: number;
}

/** Biaya operasional satu PO, di luar bahan */
export interface OperatingCosts {
  utilities: number;
  labor: number;
  other: number;
}

export interface OrderItemSummary {
  id?: number;
  qty: number;
  unit_price?: number;
  subtotal?: number;
  product_name: string;
  unit: string;
  image_url?: string;
}

export interface PaymentRecord {
  id: number;
  order_id?: number;
  type: PaymentType;
  amount: number;
  proof_url: string;
  status: PaymentStatus;
  verified_at: string | null;
  verified_by_name?: string | null;
  note: string;
  created_at: string;
  order_code?: string;
  order_status?: OrderStatus;
  total_amount?: number;
  paid_amount?: number;
  buyer_name?: string;
  buyer_phone?: string;
  batch_id?: number;
  batch_name?: string;
}

export interface OrderDetail {
  id: number;
  batch_id: number;
  buyer_id?: number;
  code: string;
  status: OrderStatus;
  payment_mode: 'dp' | 'full';
  total_amount: number;
  dp_amount: number;
  paid_amount: number;
  pickup_slot_id: number;
  pickup_code: string;
  buyer_note: string;
  /** 'whatsapp' = dicatat penjual dari chat; pembelinya tidak punya akun */
  source?: OrderSource;
  /** Lewat waktu ini pesanan yang belum dibayar batal otomatis. Null untuk pesanan lama. */
  payment_due_at?: string | null;
  /** 1 jika ada bukti transfer yang belum dicek penjual. Hanya diisi di halaman penjual. */
  has_pending_proof?: number;
  created_at: string;
  buyer_name?: string;
  buyer_phone?: string;
  buyer_email?: string;
  batch_name: string;
  batch_close_at?: string;
  pickup_start?: string;
  pickup_end?: string;
  store_name?: string;
  store_slug?: string;
  store_city?: string;
  store_whatsapp?: string;
  store_bank_info?: string;
  slot_start: string;
  slot_end: string;
  items?: OrderItemSummary[];
  payments?: PaymentRecord[];
}

export interface IngredientRecord {
  id: number;
  store_id: number;
  name: string;
  unit: string;
  current_stock: number;
  unit_cost: number;
  /** Harga beli per kemasan, mis. 1 kg Rp14.500. Null untuk data lama. */
  pack_qty: number | null;
  pack_unit: string | null;
  pack_price: number | null;
  created_at: string;
}

export interface RecipeIngredientRow {
  id?: number;
  ingredient_id: number;
  qty: number;
  unit: string;
  ingredient_name?: string;
  unit_cost?: number;
  stock_unit?: string;
}

export interface AdminProductRecord {
  id: number;
  store_id: number;
  name: string;
  description: string;
  unit: string;
  price: number;
  image_url: string;
  is_active: boolean;
  /** Perkiraan modal bahan per item, dipakai jika resep belum ada */
  estimated_cost: number | null;
  created_at: string;
  recipe: {
    id: number;
    product_id: number;
    yield_qty: number;
    yield_unit: string;
    notes: string;
    ingredients: RecipeIngredientRow[];
  } | null;
}

export interface ShoppingListItemRow {
  id?: number;
  ingredient_id: number;
  ingredient_name: string;
  unit: string;
  unit_cost: number;
  required_qty: number;
  stock_qty: number;
  to_buy_qty: number;
  estimated_cost: number;
  reserved_qty: number;
  live_stock?: number;
}

export interface ShoppingListRecord {
  id: number;
  batch_id: number;
  generated_at: string;
  total_estimated_cost: number;
  items: ShoppingListItemRow[];
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  link: string;
  is_read: number;
  created_at: string;
}

export interface BatchBreakEven extends BreakEvenProgress {
  /** Item dari pesanan yang DP-nya belum terverifikasi; belum dihitung ke progres */
  pendingItems: number;
  /** Uang yang benar-benar sudah masuk dari pesanan terjual; sisanya belum dilunasi pembeli */
  receivedAmount: number;
  costs: OperatingCosts;
  products: Array<ProductCost & { productId: number; name: string; price: number }>;
}

/** Produk terpesan yang bahannya tidak masuk (penuh) ke daftar belanja */
export interface ShoppingListGap {
  name: string;
  qty: number;
  unit: string;
  reason: string;
}
