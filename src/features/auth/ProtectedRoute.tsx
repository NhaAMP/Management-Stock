import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Spinner } from '@/components/ui/Spinner'
import AccountStatusPage from '@/pages/AccountStatusPage'
import { useAuth } from './useAuth'

export function ProtectedRoute() {
  const { loading, session, profile, profileError } = useAuth()
  const location = useLocation()

  if (loading) return <Spinner fullPage />
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />
  if (profileError || !profile) return <AccountStatusPage variant="error" />
  if (!profile.is_active) return <AccountStatusPage variant="pending" />

  return <Outlet />
}
