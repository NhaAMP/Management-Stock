import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Menu, X } from 'lucide-react'
import { NAV_ITEMS } from '@/config/nav'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { UserMenu } from '@/components/UserMenu'
import { useAuth } from '@/features/auth/useAuth'
import { cn } from '@/lib/cn'

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const items = NAV_ITEMS.filter(
    (item) => !item.roles || (profile && item.roles.includes(profile.role)),
  )

  return (
    <>
      <div className="flex h-16 items-center gap-3 border-b border-[#2b3639] px-4">
        <div className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-[#fcfbf8] p-1 shadow-sm">
          <img src="/logo.png" alt={t('app.name')} className="max-h-full max-w-full object-contain" />
        </div>
        <span className="truncate text-base font-bold tracking-tight text-[#f5f4ef]">
          {t('app.name')}
        </span>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {items.map(({ to, labelKey, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-[#0f766e] text-white shadow-sm'
                  : 'text-[#cbd5d1] hover:bg-[#263134] hover:text-[#fcfbf8]',
              )
            }
          >
            <Icon className="size-5 shrink-0" />
            {t(labelKey)}
          </NavLink>
        ))}
      </nav>
    </>
  )
}

export function AppShell() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <div className="flex h-dvh overflow-hidden print:h-auto print:overflow-visible">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#2b3639] bg-[#1c2426] lg:flex print:hidden">
        <SidebarContent />
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-900/50"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex h-full w-72 max-w-[85%] flex-col bg-[#1c2426] shadow-xl">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('common.close')}
              className="absolute right-3 top-4 rounded-md p-1 text-[#cbd5d1] hover:bg-[#263134] hover:text-white"
            >
              <X className="size-5" />
            </button>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#f5f4ef] print:bg-white">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#e6e2d8] bg-[#fcfbf8] px-4 print:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t('common.menu')}
            className="rounded-md p-2 text-[#374151] hover:bg-[#ebe8df] lg:hidden"
          >
            <Menu className="size-5" />
          </button>
          <div className="ml-auto flex items-center gap-3">
            <LanguageSwitcher />
            <UserMenu />
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-4 pb-16 md:p-6 md:pb-20 print:overflow-visible print:bg-white print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
