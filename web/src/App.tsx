import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { AuthProvider } from './lib/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { StorefrontPage } from './pages/StorefrontPage';
import { ItemPage } from './pages/ItemPage';
import { AdminPage } from './pages/AdminPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';

function LegacyHashRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    // Support old links like /#admin
    if (window.location.hash === '#admin' && location.pathname !== '/admin') {
      navigate('/admin', { replace: true });
    }
    // Supabase recovery links sometimes arrive as /#access_token=...&type=recovery
    const hash = window.location.hash;
    if (hash.includes('type=recovery')) {
      navigate('/admin/reset' + (window.location.search || ''), { replace: true });
    }
  }, [location.pathname, navigate]);
  return null;
}

export default function App() {
  return (
    <HelmetProvider>
      <AuthProvider>
        <ErrorBoundary>
          <BrowserRouter>
            <LegacyHashRedirect />
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<StorefrontPage />} />
                <Route path="/i/:slug" element={<ItemPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/admin/reset" element={<ResetPasswordPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </ErrorBoundary>
      </AuthProvider>
    </HelmetProvider>
  );
}
