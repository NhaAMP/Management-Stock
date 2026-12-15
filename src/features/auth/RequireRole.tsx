import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from './useAuth'
import type { AppRole } from './types'

export function RequireRole({ roles }: { roles: AppRole[] }) {
  const { profile } = useAuth()
  if (!profile || !roles.includes(profile.role)) return <Navigate to="/" replace />
  return <Outlet />
}
