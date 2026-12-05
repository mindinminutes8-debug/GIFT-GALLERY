import React, { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { BackToTop } from './components/BackToTop';
import { CartDrawer } from './components/CartDrawer';
import { CategoryStrip } from './components/CategoryStrip';
import { DynamicSeoHead } from './components/DynamicSeoHead';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { MandatoryProfileModal } from './components/MandatoryProfileModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { SidebarDrawer } from './components/SidebarDrawer';
import { ToastContainer } from './components/ToastContainer';
import { WhatsAppFloat } from './components/WhatsAppFloat';
import { AuthProvider } from './contexts/AuthContext';
import { CartProvider } from './contexts/CartContext';
import { NavigationProvider } from './contexts/NavigationContext';
import { ToastProvider } from './contexts/ToastContext';
import { WishlistProvider } from './contexts/WishlistContext';
import { testFirestoreConnection } from './lib/firebase';
import { AboutPage } from './pages/AboutPage';
import { AdminPage } from './pages/AdminPage';
import { BookAppointmentPage } from './pages/BookAppointmentPage';
import { CartPage } from './pages/CartPage';
import { CategoryPage } from './pages/CategoryPage';
import { CheckoutCancelPage } from './pages/CheckoutCancelPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { CheckoutSuccessPage } from './pages/CheckoutSuccessPage';
import { ContactPage } from './pages/ContactPage';
import { FAQPage } from './pages/FAQPage';
import { GiftStudioPage } from './pages/GiftStudioPage';
import { HomePage } from './pages/HomePage';
import { LegalPages } from './pages/LegalPages';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { ProfilePage } from './pages/ProfilePage';
import { ShippingPage } from './pages/ShippingPage';
import { ShopPage } from './pages/ShopPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { WishlistPage } from './pages/WishlistPage';

function ScrollToTopOnNavigate() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

export default function App() {
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <WishlistProvider>
          <NavigationProvider>
            <ToastProvider>
              <CartProvider>
                <DynamicSeoHead />
                <ScrollToTopOnNavigate />
                <div className="min-h-screen flex flex-col bg-cream text-text-main font-sans selection:bg-burgundy selection:text-white overflow-x-clip">
                  <Header />
                  <CategoryStrip />
                  <SidebarDrawer />
                  <CartDrawer />
                  <ToastContainer />
                  <MandatoryProfileModal />

                  <main className="flex-1 w-full">
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/shop" element={<ShopPage />} />
                      <Route path="/category/:categorySlug" element={<CategoryPage />} />
                      <Route
                        path="/category/:categorySlug/:subcategorySlug"
                        element={<CategoryPage />}
                      />
                      <Route path="/product/:id" element={<ProductDetailPage />} />
                      <Route path="/gift-studio" element={<GiftStudioPage />} />
                      <Route path="/cart" element={<CartPage />} />
                      <Route path="/checkout" element={<CheckoutPage />} />
                      <Route path="/checkout/success" element={<CheckoutSuccessPage />} />
                      <Route path="/checkout/cancel" element={<CheckoutCancelPage />} />
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/profile" element={<ProfilePage />} />
                      <Route path="/track-order" element={<TrackOrderPage />} />
                      <Route path="/wishlist" element={<WishlistPage />} />
                      <Route path="/admin" element={<AdminPage />} />
                      <Route path="/about" element={<AboutPage />} />
                      <Route path="/contact" element={<ContactPage />} />
                      <Route path="/book-appointment" element={<BookAppointmentPage />} />
                      <Route path="/faq" element={<FAQPage />} />
                      <Route path="/shipping" element={<ShippingPage />} />
                      <Route path="/privacy-policy" element={<LegalPages />} />
                      <Route path="/terms-of-service" element={<LegalPages />} />
                      <Route path="/refund-policy" element={<LegalPages />} />
                      <Route path="*" element={<NotFoundPage />} />
                    </Routes>
                  </main>

                  <Footer />
                  <BackToTop />
                  <WhatsAppFloat />
                  <MobileBottomNav />
                </div>
              </CartProvider>
            </ToastProvider>
          </NavigationProvider>
        </WishlistProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
