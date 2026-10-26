import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import ProtectedRoute from './components/ProtectedRoute';
import InstallPWA from './components/InstallPWA';
import ActivityTracker from './components/ActivityTracker';
import MaintenanceGate from './components/MaintenanceGate';
import './App.css';

// Lazy load pages
const Login = lazy(() => import('./pages/Login'));
const Landing = lazy(() => import('./pages/Landing'));
const CategoryPage = lazy(() => import('./pages/CategoryPage'));
const ProductDetail = lazy(() => import('./pages/ProductDetail'));
const Cart = lazy(() => import('./pages/Cart'));
const Checkout = lazy(() => import('./pages/Checkout'));
const OrderConfirmation = lazy(() => import('./pages/OrderConfirmation'));
const DistributorDashboard = lazy(() => import('./pages/DistributorDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const AnalyticsDashboard = lazy(() => import('./pages/AnalyticsDashboard'));
const ReportsDashboard = lazy(() => import('./pages/ReportsDashboard'));
const TermsPage = lazy(() => import('./pages/TermsPage'));
const ReturnPolicyPage = lazy(() => import('./pages/ReturnPolicyPage'));
const WarehouseDashboard = lazy(() => import('./pages/WarehouseDashboard'));
const SalesDashboard = lazy(() => import('./pages/SalesDashboard'));
const ManagementDashboard = lazy(() => import('./pages/ManagementDashboard'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));



const LoadingFallback = () => (
  <div className="flex items-center justify-center min-h-screen bg-white dark:bg-black">
    <div className="w-12 h-12 border-4 border-neutral-200 border-t-red-600 rounded-full animate-spin"></div>
  </div>
);


function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <ActivityTracker />
        <MaintenanceGate>
        <Suspense fallback={<LoadingFallback />}>
          <Routes>
            <Route path="/" element={<ProtectedRoute><Landing /></ProtectedRoute>} />
            <Route path="/login" element={<Login />} />
            <Route path="/category/:slug" element={<ProtectedRoute><CategoryPage /></ProtectedRoute>} />
            <Route path="/product/:id" element={<ProtectedRoute><ProductDetail /></ProtectedRoute>} />
            <Route path="/cart" element={<ProtectedRoute><Cart /></ProtectedRoute>} />
            <Route path="/checkout" element={<ProtectedRoute><Checkout /></ProtectedRoute>} />
            <Route path="/order-confirmation/:orderId" element={<ProtectedRoute><OrderConfirmation /></ProtectedRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute><DistributorDashboard /></ProtectedRoute>} />

            <Route path="/admin" element={<ProtectedRoute adminOnly><AdminDashboard /></ProtectedRoute>} />
            <Route path="/admin/analytics" element={<ProtectedRoute adminOnly><AnalyticsDashboard /></ProtectedRoute>} />
            <Route path="/admin/reports" element={<ProtectedRoute adminOnly><ReportsDashboard /></ProtectedRoute>} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/returns" element={<ReturnPolicyPage />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/warehouse" element={<ProtectedRoute warehouseOnly><WarehouseDashboard /></ProtectedRoute>} />
            <Route path="/sales" element={<ProtectedRoute salesOnly><SalesDashboard /></ProtectedRoute>} />
            <Route path="/management" element={<ProtectedRoute managementOnly><ManagementDashboard /></ProtectedRoute>} />

          </Routes>
        </Suspense>
        </MaintenanceGate>
        <InstallPWA />
      </BrowserRouter>
      <Toaster position="top-right" richColors duration={2000} />
    </div>
  );
}

export default App;
