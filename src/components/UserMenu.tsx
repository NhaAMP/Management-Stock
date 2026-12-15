import { LogOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/useAuth'
import { Button } from '@/components/ui/Button'

export function UserMenu() {
  const { t } = useTranslation()
  const { profile, user, signOut } = useAuth()
  if (!profile) return null

  const displayName = profile.full_name || user?.email || ''

  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right leading-tight sm:block">
        <div className="max-w-48 truncate text-sm font-medium text-[#1f2937]">{displayName}</div>
        <div className="text-xs text-[#6b7280]">{t(`roles.${profile.role}`)}</div>
      </div>
      <Button variant="secondary" size="sm" onClick={() => void signOut()}>
        <LogOut className="size-4" />
        <span className="hidden sm:inline">{t('auth.logout')}</span>
        <span className="sr-only sm:hidden">{t('auth.logout')}</span>
      </Button>
    </div>
  )
}
