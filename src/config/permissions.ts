import type { AppRole } from '@/features/auth/types'

export const PERMISSIONS = {
  manageProducts: ['admin', 'manager'],
  manageCustomers: ['admin', 'manager', 'staff'],
  manageSuppliers: ['admin', 'manager'],
  recordStockAndSales: ['admin', 'manager', 'staff'],
  recordOpeningStock: ['admin', 'manager'],
  viewPurchasesAndCosts: ['admin', 'manager'],
  viewProfitReports: ['admin', 'manager'],
  manageExchangeRates: ['admin', 'manager'],
  manageUsers: ['admin'],
} as const satisfies Record<string, readonly AppRole[]>

export type Permission = keyof typeof PERMISSIONS

export function can(role: AppRole | undefined, permission: Permission): boolean {
  if (!role) return false
  return (PERMISSIONS[permission] as readonly AppRole[]).includes(role)
}
