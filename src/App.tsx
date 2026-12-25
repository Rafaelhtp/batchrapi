import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { Navbar } from './components/domain/Navbar';
import { LandingPage } from './pages/LandingPage';
import { StorePage } from './pages/StorePage';
import { BatchDetailPage } from './pages/BatchDetailPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrdersPage } from './pages/OrdersPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminBatchesPage } from './pages/admin/AdminBatchesPage';
import { AdminBatchDetailPage } from './pages/admin/AdminBatchDetailPage';
import { AdminShoppingListPage } from './pages/admin/AdminShoppingListPage';
import { AdminPaymentsPage } from './pages/admin/AdminPaymentsPage';
import { AdminPickupPage } from './pages/admin/AdminPickupPage';
import { AdminProductsPage } from './pages/admin/AdminProductsPage';
import { AdminIngredientsPage } from './pages/admin/AdminIngredientsPage';

function Footer() {
  return (
    <footer className="border-t border-stone-200 bg-white mt-auto no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-500">
        <div>
          <strong className="text-stone-900">BatchRapi</strong> — Sistem Operasional Open PO Anti-Boncos untuk UMKM Kuliner Rumahan.
        </div>
        <div className="flex items-center gap-4">
          <Link to="/" className="hover:text-stone-900">
            Open PO
          </Link>
          <Link to="/orders" className="hover:text-stone-900">
            Pesanan Saya
          </Link>
          <Link to="/admin" className="hover:text-stone-900">
            Dashboard UMKM
          </Link>
        </div>
      </div>
    </footer>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <div className="min-h-screen flex flex-col bg-[#FAFAF9] text-stone-900">
            <Navbar />
            <div className="flex-1">
              <Routes>
                {/* Public & Buyer Routes */}
                <Route path="/" element={<LandingPage />} />
                <Route path="/stores/:slug" element={<StorePage />} />
                <Route path="/batches/:id" element={<BatchDetailPage />} />
                <Route path="/checkout/:batchId" element={<CheckoutPage />} />
                <Route path="/orders" element={<OrdersPage />} />
                <Route path="/orders/:id" element={<OrderDetailPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />

                {/* Admin UMKM Routes */}
                <Route path="/admin" element={<AdminDashboardPage />} />
                <Route path="/admin/batches" element={<AdminBatchesPage />} />
                <Route path="/admin/batches/:id" element={<AdminBatchDetailPage />} />
                <Route path="/admin/batches/:id/shopping-list" element={<AdminShoppingListPage />} />
                <Route path="/admin/payments" element={<AdminPaymentsPage />} />
                <Route path="/admin/pickup" element={<AdminPickupPage />} />
                <Route path="/admin/products" element={<AdminProductsPage />} />
                <Route path="/admin/ingredients" element={<AdminIngredientsPage />} />

                {/* Fallback */}
                <Route path="*" element={<LandingPage />} />
              </Routes>
            </div>
            <Footer />
            <Toaster position="top-right" richColors closeButton />
          </div>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
