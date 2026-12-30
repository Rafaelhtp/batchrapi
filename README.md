<p align="center">
  <img src="docs/logo-takar-readme.png" alt="Logo TAKAR, Culinary Business Management System" width="280" />
</p>

# TAKAR — Culinary Business Management System

**TAKAR** (Sistem Pengelolaan Usaha Kuliner) adalah aplikasi web *full-stack* untuk UMKM kuliner rumahan (kue basah, dimsum, frozen food, hampers, katering) yang mengelola siklus lengkap **Open PO**:

`Simulasi laba` → `Buka PO` → `Terima pesanan (kuota & jam ambil terkunci)` → `DP → pelunasan` → `Daftar belanja otomatis` → `Serah terima dengan kode ambil`.

**Coba langsung:** [takar-production-71751258.up.railway.app](https://takar-production-71751258.up.railway.app) (tanpa mendaftar lewat [`/coba`](https://takar-production-71751258.up.railway.app/coba))

---

## Anti-Boncos: Tahu Untungnya Sebelum Memasak

Banyak dapur rumahan baru tahu rugi setelah PO selesai. TAKAR menghitungnya **sebelum PO dibuka**, lalu memantaunya selama PO berjalan.

- **Modal per item** dihitung dari resep dan harga beli bahan. Penjual yang belum punya resep bisa mengisi perkiraan modal.
- **Sebelum PO dibuka**, formulir menampilkan berapa item yang harus terjual supaya balik modal, dan laba jika kuotanya habis. Biaya gas, upah, dan bensin ikut dihitung.
- **Peringatan muncul** jika harga jual tidak menutup modal, titik balik modal melebihi kuota, atau modalnya belum diisi. PO tetap bisa dibuka setelah penjual mengonfirmasi.
- **Selama PO berjalan**, halaman PO menunjukkan progres balik modal dari pesanan yang DP-nya sudah diverifikasi. Uang yang sudah diterima dan yang belum lunas ditulis terpisah.
- **Setelah PO selesai**, modal per item dikunci (`batch_products.locked_hpp`), jadi laba PO lama tidak berubah saat harga bahan naik.

```
modal per item   = total harga bahan dalam resep / jumlah hasil resep
margin per item  = harga jual - modal per item
balik modal      = jumlah item terkecil yang total marginnya >= gas & listrik + upah + biaya lain
```

Jika PO berisi beberapa produk, komposisinya mengikuti perbandingan kuota tiap produk. Perhitungannya ada di `src/lib/profit.ts` (dipakai bersama oleh formulir dan server) dan `src/server/breakEven.ts`, dengan test di `tests/profit.test.ts`.

---

## Ringkasan Arsitektur & Keputusan Teknis

- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + komponen UI bergaya shadcn/ui (`Young Serif` untuk judul, `Source Sans 3` untuk teks dan angka dengan `tabular-nums`, mobile-first hingga `375px`).
- **Backend**: Express + TypeScript (`server.ts`) dengan validasi **Zod** di seluruh *boundary* API & formulir, autentikasi email/password (`scrypt` + token sesi HMAC-SHA256 dalam cookie `httpOnly`, `SameSite=Lax`, berlaku 7 hari), dan RBAC ketat (`buyer` vs `admin`).
- **Database**: **SQLite (`better-sqlite3`, mode WAL)** — dipilih karena cukup satu berkas tanpa server database terpisah, sehingga murah dijalankan untuk UMKM. Berisi **16 tabel relasional** dengan `PRAGMA foreign_keys = ON` dan transaksi eksklusif `BEGIN IMMEDIATE` (setara `SELECT ... FOR UPDATE`) untuk anti *over-order* & anti *race condition* jam ambil.
- **Health Check**: `GET /api/health` mengembalikan status koneksi DB, engine, jumlah entitas, dan versi aplikasi.

---

## Skema Database Relasional

1. `users` — akun pembeli & penjual (`buyer` dan `admin`)
2. `stores` — profil dapur UMKM, kota, WhatsApp, rekening, persentase DP bawaan
3. `products` — katalog menu per toko
4. `ingredients` — daftar bahan baku, satuan, stok terkini, dan harga satuan
5. `recipes` — resep dasar 1-to-1 dengan produk (`yield_qty`, `yield_unit`)
6. `recipe_ingredients` — komposisi bahan baku per resep (BoM)
7. `batches` — siklus Open PO (`open`, `closed`, `production`, `done`), kuota maksimal & terpesan
8. `batch_products` — alokasi kuota, harga jual yang dikunci saat PO dibuat, dan modal per item yang dikunci saat PO selesai
9. `pickup_slots` — jendela jam pengambilan & kapasitas per slot
10. `orders` — pesanan dengan `code` unik, `pickup_code` 6 karakter unik, `idempotency_key`, nominal Rupiah bulat, batas waktu bayar (`payment_due_at`), dan asal pesanan (`source`: `app` atau `whatsapp`)
11. `order_items` — rincian produk per pesanan
12. `payments` — buku besar DP & pelunasan (`pending`, `verified`, `rejected`) dengan bukti transfer
13. `shopping_lists` — snapshot daftar belanja BoM yang auditable
14. `shopping_list_items` — rincian kebutuhan produksi, stok snapshot, stok yang dijatah untuk PO lain, wajib beli, dan estimasi biaya
15. `batch_stock_usage` — bahan yang sudah dipotong dari stok saat PO diproduksi, supaya bisa dikembalikan jika batal
16. `notifications` — notifikasi in-app (pesanan baru, verifikasi pembayaran, pengingat PO tutup < 1 jam)

---

## Diagram Alur Checkout Atomik & Kalkulasi BoM

### Alur Checkout Atomik (Anti Over-Order)
```
[Buyer Submit Checkout + idempotencyKey]
          │
          ▼
  BEGIN IMMEDIATE TX (Exclusive Write Lock)
          │
          ├─► Cek idempotencyKey ──► Ada? Kembalikan order lama (anti double-submit)
          ├─► Cek batch.status == 'open' & open_at <= now <= close_at
          ├─► Cek kuota per batch_product & total max_quota batch
          ├─► Cek pickup_slots.booked_count < capacity
          ├─► Hitung total & DP (BigInt Rupiah bulat, tanpa float)
          ├─► INSERT orders + order_items (+ opsional payment proof)
          ├─► UPDATE booked_qty, booked_quota, booked_count
          ├─► Jika kuota tersisa == 0 ──► AUTO-SET batch.status = 'closed'
          └─► COMMIT + Notifikasi penjual
```

### Pesanan WhatsApp & Batas Waktu DP
- **Input pesanan WhatsApp**: penjual mencatat nama, nomor, dan pesanan dari halaman **Kelola PO**. Pembeli tidak perlu akun. Pesanan memakai checkout atomik yang sama, jadi kuota dan slotnya ikut terkunci. `orders.buyer_id` berisi akun penjual yang mencatat; data pembeli ada di `customer_name` dan `customer_phone`.
- **Batas waktu DP**: diatur per PO (`batches.dp_deadline_hours`, default 24 jam). Pesanan yang lewat batas dibatalkan pada permintaan API berikutnya, sebelum data kuota dibaca, lalu kuota produk, PO, dan slotnya dikembalikan.
- **Tidak ikut dibatalkan**: pesanan dengan bukti transfer yang masih menunggu verifikasi, dan pesanan lama tanpa `payment_due_at`. Jika bukti ditolak, pembeli punya waktu minimal 3 jam (atau sesuai batas PO jika lebih pendek) untuk mengunggah ulang.
- **Mengubah PO**: selama belum diproduksi, penjual bisa memperbaiki nama, waktu tutup, kuota, dan catatan. Kuota tidak bisa lebih kecil dari yang sudah dipesan. Harga dan jam ambil dikunci karena pembeli memesan berdasarkan keduanya; mengubah harga produk hanya berlaku untuk PO berikutnya.
- **PO dibuka lagi** jika tertutup karena kuota habis lalu kuotanya kembali, selama waktu tutup belum lewat dan daftar belanja belum dibuat.

### Alur BoM Engine (Daftar Belanja Otomatis)
```
[Penjual klik "Buat Daftar Belanja" pada PO berstatus closed]
          │
          ▼
  Ambil semua order aktif (status >= 'dp_paid': dp_paid, paid, ready, picked_up)
  (Abaikan pending_payment & cancelled)
          │
          ▼
  Explode: SUM( (order_item.qty / recipe.yield_qty) * recipe_ingredient.qty )
  Agregasi per ingredient_id
          │
          ▼
  stock_qty      = ingredients.current_stock - bahan yang sudah dijatah untuk PO lain
  to_buy_qty     = MAX(0, required_qty - stock_qty)
  estimated_cost = CEIL(to_buy_qty * ingredients.unit_cost)
          │
          ▼
  Simpan snapshot ke shopping_lists & shopping_list_items (Export CSV / Cetak)
          │
          ▼
  Status PO → production: current_stock dikurangi sesuai resep (dikembalikan jika batal)
```

Jika dua PO memakai bahan yang sama, PO yang daftar belanjanya dibuat lebih dulu didahulukan memakai stok. Aturan perubahan status ada di `src/server/batchStatus.ts`, dengan test di `tests/batchLock.test.ts`.

---

## Setup Lokal & Perintah Penting

```bash
# 1. Install dependensi (versinya persis seperti di package-lock.json)
npm ci

# 2. (Opsional) Salin environment variables
cp .env.example .env

# 3. Jalankan seed data demo (gunakan -- --reset untuk mengulang dari awal)
npm run db:seed
# npm run db:seed -- --reset

# 4. Jalankan server development (port 3000)
npm run dev

# 5. Jalankan seluruh unit test (Vitest)
npm test

# 6. Verifikasi TypeScript & production build
npm run lint
npm run build
```

Ketiga pemeriksaan itu juga berjalan otomatis di GitHub setiap ada perubahan di `main` atau pull request (`.github/workflows/test.yml`).

### Menjalankan di Hosting

`Dockerfile` memasang, membangun, dan menjalankan aplikasi di hosting yang mendukung Docker (misalnya Railway). Yang perlu diatur:

1. Pasang **penyimpanan permanen** (volume) di folder `/data`. Database dan bukti transfer disimpan di sana (`src/db/storage.ts`).
2. Isi variabel **`SESSION_SECRET`** dengan kunci acak. Cara membuatnya ada di `.env.example`.

Supaya web publik tidak mudah disalahgunakan, server membatasi per alamat pengunjung: 10 kali salah kata sandi per 15 menit, 20 pendaftaran, 30 dapur coba, dan 40 unggahan gambar per jam. Unggahan juga berhenti saat total gambar mencapai 300 MB, supaya database tetap punya ruang.

Saat pertama kali menyala, database kosong otomatis diisi data contoh. Untuk memeriksa apakah server hidup, buka `/api/health`. Di Railway, `permanentStorage` di sana harus `true`; kalau `false`, volumenya belum terpasang dan data hilang setiap kali web diperbarui.

---

## Mode Coba (untuk juri)

Buka **`/coba`**. Server membuat dapur contoh milik pengunjung itu saja (produk, resep, dan stok bahan sudah terisi), lalu langsung masuk tanpa pendaftaran. Panduan di bawah layar mengikuti lima langkah:

1. **Buat Open PO**: formulir sudah terisi contoh, lengkap dengan perkiraan laba sebelum PO dibuka.
2. **Terima pesanan**: lima pesanan contoh masuk dari halaman PO dan WhatsApp. Bisa juga memesan sendiri sebagai pembeli.
3. **Periksa pembayaran**: tiga bukti transfer menunggu, salah satunya sengaja kurang bayar.
4. **Hitung bahan**: PO ditutup, lalu daftar belanja dihitung dari resep, pesanan yang sudah dibayar, dan stok.
5. **Lihat laba**: laba bersih PO, dengan uang yang sudah diterima dan yang belum lunas ditulis terpisah.

- Pesanan contoh memakai fungsi checkout dan pembayaran yang sama dengan toko sungguhan (`src/server/trial.ts`), jadi kuota, jam ambil, DP, dan daftar belanjanya nyata.
- Toko coba ditandai `stores.is_trial`, tidak tampil di beranda, dan dihapus setelah 7 hari atau saat jumlahnya melewati 200.

---

## Kredensial Akun Demo

Semua akun demo memakai kata sandi: **`demo1234`** (juga tersedia tombol login cepat 1-klik di halaman `/login`):

| Peran | Nama / Toko | Email | Kata Sandi |
| :--- | :--- | :--- | :--- |
| **Penjual (Bandung)** | Dapur Bu Sari | `sari@takar.test` | `demo1234` |
| **Penjual (Jakarta)** | Dimsum Mbak Rina | `rina@takar.test` | `demo1234` |
| **Pembeli 1** | Andi Pratama | `andi@pembeli.id` | `demo1234` |
| **Pembeli 2** | Nadia Kusuma | `nadia@pembeli.id` | `demo1234` |

Kata sandi akun ini diketahui semua orang, jadi toko contohnya dilindungi:
- Nama toko, nomor WhatsApp, rekening, dan kata sandinya tidak bisa diubah.
- Di hosting, isi toko contoh (produk, bahan, PO, dan pesanan) kembali seperti semula setiap pukul 03.00 WIB. Toko lain tidak disentuh. Kodenya ada di `restoreDemoData` (`src/db/seed.ts`), dengan test di `tests/online.test.ts`.

### Tips Uji Cepat
- **Cek Anti-Boncos**: Masuk sebagai `sari@takar.test` → **Jadwal PO** → *Open PO Akhir Pekan #14* (sudah melewati balik modal).
- **Cek Daftar Belanja**: Masuk sebagai `sari@takar.test` → **Jadwal PO** → *Open PO Spesial Keluarga #13* → **Lihat Daftar Belanja**.
- **Cek Verifikasi Pembayaran**: Masuk sebagai `sari@takar.test` → **Verifikasi Bayar** (ada bukti DP `PO-20261224-A101` menunggu persetujuan).
- **Cek Kode Ambil**: Masuk sebagai `sari@takar.test` → **Jadwal Ambil** → masukkan kode **`X6D3Q8`** untuk pesanan yang sudah siap diambil.
- **Cek Pelunasan Pembeli**: Masuk sebagai `andi@pembeli.id` → **Pesanan Saya** → buka `PO-20261224-B202` (status *DP Terverifikasi*) untuk unggah bukti pelunasan.
