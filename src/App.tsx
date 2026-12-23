import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ProtectedRoute } from '@/features/auth/ProtectedRoute'
import { RequireRole } from '@/features/auth/RequireRole'
import { AppShell } from '@/components/AppShell'
import LoginPage from '@/pages/LoginPage'
import ResetPasswordPage from '@/pages/ResetPasswordPage'
import DashboardPage from '@/pages/DashboardPage'
import ProductsPage from '@/pages/ProductsPage'
import InventoryPage from '@/pages/InventoryPage'
import CategoriesPage from '@/pages/CategoriesPage'
import StockPage from '@/pages/StockPage'
import SerialsPage from '@/pages/SerialsPage'
import CustomersPage from '@/pages/CustomersPage'
import SuppliersPage from '@/pages/SuppliersPage'
import PurchasesPage from '@/pages/PurchasesPage'
import NewPurchasePage from '@/pages/NewPurchasePage'
import CodesPage from '@/pages/CodesPage'
import CashbookPage from '@/pages/CashbookPage'
import PosPage from '@/pages/PosPage'
import SalesPage from '@/pages/SalesPage'
import ShiftsPage from '@/pages/ShiftsPage'
import UsersPage from '@/pages/UsersPage'
import SettingsPage from '@/pages/SettingsPage'
import ReportsPage from '@/pages/ReportsPage'
import NotFoundPage from '@/pages/NotFoundPage'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/recovery" element={<ResetPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="products" element={<ProductsPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="categories" element={<CategoriesPage />} />
              <Route path="stock" element={<StockPage />} />
              <Route path="serials" element={<SerialsPage />} />
              <Route path="customers" element={<CustomersPage />} />

              <Route element={<RequireRole roles={['admin', 'manager', 'staff']} />}>
                <Route path="pos" element={<PosPage />} />
                <Route path="sales" element={<SalesPage />} />
                <Route path="shifts" element={<ShiftsPage />} />
                <Route path="cashbook" element={<CashbookPage />} />
              </Route>

              <Route element={<RequireRole roles={['admin', 'manager']} />}>
                <Route path="suppliers" element={<SuppliersPage />} />
                <Route path="purchases" element={<PurchasesPage />} />
                <Route path="purchases/new" element={<NewPurchasePage />} />
                <Route path="codes" element={<CodesPage />} />
                <Route path="reports" element={<ReportsPage />} />
              </Route>

              <Route element={<RequireRole roles={['admin']} />}>
                <Route path="users" element={<UsersPage />} />
                <Route path="settings" element={<SettingsPage />}>
                  <Route index element={<Navigate to="general" replace />} />
                  <Route path="general" element={<SettingsPage.General />} />
                  <Route path="currency" element={<SettingsPage.Currency />} />
                  <Route path="codes" element={<SettingsPage.Codes />} />
                  <Route path="backups" element={<SettingsPage.Backups />} />
                  <Route path="system-reset" element={<SettingsPage.SystemReset />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
