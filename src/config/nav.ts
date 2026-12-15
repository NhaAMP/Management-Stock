import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Clock,
  LayoutDashboard,
  Package,
  PackagePlus,
  Receipt,
  ScanBarcode,
  Settings,
  ShoppingCart,
  Tags,
  Truck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { AppRole } from '@/features/auth/types'

export interface NavItem {
  to: string
  labelKey: string
  icon: LucideIcon
  /** If omitted, every active user sees the item. */
  roles?: AppRole[]
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/pos', labelKey: 'nav.pos', icon: ShoppingCart, roles: ['admin', 'manager', 'staff'] },
  { to: '/sales', labelKey: 'nav.sales', icon: Receipt, roles: ['admin', 'manager', 'staff'] },
  { to: '/shifts', labelKey: 'nav.shifts', icon: Clock, roles: ['admin', 'manager', 'staff'] },
  { to: '/products', labelKey: 'nav.products', icon: Package },
  { to: '/inventory', labelKey: 'nav.inventory', icon: Boxes },
  { to: '/categories', labelKey: 'nav.categories', icon: Tags },
  { to: '/stock', labelKey: 'nav.stock', icon: ArrowLeftRight },
  { to: '/serials', labelKey: 'nav.serials', icon: ScanBarcode },
  { to: '/customers', labelKey: 'nav.customers', icon: Users },
  { to: '/suppliers', labelKey: 'nav.suppliers', icon: Truck, roles: ['admin', 'manager'] },
  { to: '/purchases', labelKey: 'nav.purchases', icon: PackagePlus, roles: ['admin', 'manager'] },
  { to: '/cashbook', labelKey: 'nav.cashbook', icon: Wallet, roles: ['admin', 'manager', 'staff'] },
  { to: '/codes', labelKey: 'nav.codes', icon: BookOpen, roles: ['admin', 'manager'] },
  { to: '/reports', labelKey: 'nav.reports', icon: BarChart3, roles: ['admin', 'manager'] },
  { to: '/users', labelKey: 'nav.users', icon: UserCog, roles: ['admin'] },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, roles: ['admin'] },
  // Next: reports, PWA
]
