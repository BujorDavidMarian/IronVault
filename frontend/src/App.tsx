import { Route, Routes } from 'react-router';
import Layout from './components/Layout';
import CatalogPage from './pages/CatalogPage';
import NotFoundPage from './pages/NotFoundPage';
import ProductPage from './pages/ProductPage';
import SearchPage from './pages/SearchPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import AccountPage from './pages/AccountPage';
import { CartProvider } from './context/CartProvider';
import { AuthProvider } from './context/AuthProvider';
import CheckoutPage from './pages/CheckoutPage';
import OrderPage from './pages/OrderPage';
import PaymentPage from './pages/PaymentPage';
import OrdersPage from './pages/OrdersPage';
import AdminLayout from './pages/admin/AdminLayout';
import AdminProductsPage from './pages/admin/AdminProductsPage';
import AdminProductFormPage from './pages/admin/AdminProductFormPage';
import AdminCategoriesPage from './pages/admin/AdminCategoriesPage';
import AdminOrdersPage from './pages/admin/AdminOrdersPage';

export default function App() {
    return (
        <AuthProvider>
            <CartProvider>
                <Routes>
                    {/* The payment page stands alone, like Stripe's hosted Checkout. */}
                    <Route path="pay/:sessionId" element={<PaymentPage />} />
                    <Route element={<Layout />}>
                        <Route index element={<CatalogPage />} />
                        <Route path="category/:slug" element={<CatalogPage />} />
                        <Route path="product/:slug" element={<ProductPage />} />
                        <Route path="search" element={<SearchPage />} />
                        <Route path="login" element={<LoginPage />} />
                        <Route path="register" element={<RegisterPage />} />
                        <Route path="account" element={<AccountPage />} />
                        <Route path="account/orders" element={<OrdersPage />} />
                        <Route path="admin" element={<AdminLayout />}>
                            <Route index element={<AdminProductsPage />} />
                            <Route path="products/new" element={<AdminProductFormPage />} />
                            <Route path="products/:id" element={<AdminProductFormPage />} />
                            <Route path="categories" element={<AdminCategoriesPage />} />
                            <Route path="orders" element={<AdminOrdersPage />} />
                        </Route>
                        <Route path="checkout" element={<CheckoutPage />} />
                        <Route path="order/:id" element={<OrderPage />} />
                        <Route path="*" element={<NotFoundPage />} />
                    </Route>
                </Routes>
            </CartProvider>
        </AuthProvider>
    );
}
