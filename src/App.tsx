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
import { AccountPage } from './pages/AccountPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminBatchesPage } from './pages/admin/AdminBatchesPage';
import { AdminBatchDetailPage } from './pages/admin/AdminBatchDetailPage';
import { AdminShoppingListPage } from './pages/admin/AdminShoppingListPage';
import { AdminPaymentsPage } from './pages/admin/AdminPaymentsPage';
import { AdminPickupPage } from './pages/admin/AdminPickupPage';
import { AdminProductsPage } from './pages/admin/AdminProductsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { TrialPage } from './pages/TrialPage';
import { TrialGuide } from './components/domain/TrialGuide';
import { AdminIngredientsPage } from './pages/admin/AdminIngredientsPage';

function Footer() {
  return (
    <footer className="bg-forest mt-auto no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-leaf-100/80">
        <div className="text-center sm:text-left">
          <strong className="text-white">TAKAR</strong>, sistem pengelolaan usaha untuk UMKM kuliner rumahan.
        </div>
        <div className="flex items-center gap-5 whitespace-nowrap">
          <Link to="/" className="hover:text-white">
            Open PO
          </Link>
          <Link to="/orders" className="hover:text-white">
            Pesanan Saya
          </Link>
          <Link to="/admin" className="hover:text-white">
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
          <div className="min-h-screen flex flex-col bg-canvas text-stone-900">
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
                <Route path="/coba" element={<TrialPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/akun" element={<AccountPage />} />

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
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </div>
            <Footer />
            <TrialGuide />
            <Toaster position="top-right" richColors closeButton />
          </div>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
