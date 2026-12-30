/** Akun contoh yang tombol masuknya ada di halaman login. Kata sandinya diketahui semua orang. */
export const DEMO_ACCOUNTS = [
  { label: 'Penjual: Dapur Bu Sari (Bandung)', email: 'sari@takar.test', role: 'admin' },
  { label: 'Penjual: Dimsum Mbak Rina (Jakarta)', email: 'rina@takar.test', role: 'admin' },
  { label: 'Pembeli: Andi Pratama', email: 'andi@pembeli.id', role: 'buyer' },
  { label: 'Pembeli: Nadia Kusuma', email: 'nadia@pembeli.id', role: 'buyer' },
];

export const isDemoAccount = (email: string | undefined) => DEMO_ACCOUNTS.some((a) => a.email === email);
