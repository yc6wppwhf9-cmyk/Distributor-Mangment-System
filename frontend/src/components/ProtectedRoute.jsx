import React from 'react';
import { Navigate } from 'react-router-dom';
import { isAuthenticated, isAdmin, isSuperAdmin, isWarehouse, isSales, isManagement } from '../utils/auth';

const ProtectedRoute = ({ children, adminOnly = false, warehouseOnly = false, salesOnly = false, managementOnly = false }) => {
  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }

  if (adminOnly && !isAdmin()) {
    return <Navigate to="/" replace />;
  }

  if (warehouseOnly && !isWarehouse() && !isAdmin()) {
    return <Navigate to="/" replace />;
  }

  if (salesOnly && !isSales() && !isAdmin()) {
    return <Navigate to="/" replace />;
  }

  if (managementOnly && !isManagement() && !isSuperAdmin()) {
    return <Navigate to="/" replace />;
  }

  // Redirect ops/management users away from distributor-only pages
  if (!adminOnly && !warehouseOnly && !salesOnly && !managementOnly && isWarehouse()) {
    return <Navigate to="/warehouse" replace />;
  }

  if (!adminOnly && !warehouseOnly && !salesOnly && !managementOnly && isSales()) {
    return <Navigate to="/sales" replace />;
  }

  if (!adminOnly && !warehouseOnly && !salesOnly && !managementOnly && isManagement()) {
    return <Navigate to="/management" replace />;
  }

  if (!adminOnly && isSuperAdmin()) {
    return <Navigate to="/admin" replace />;
  }

  return children;
};

export default ProtectedRoute;
