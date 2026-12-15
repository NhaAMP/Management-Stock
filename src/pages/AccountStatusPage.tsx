import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { useAuth } from '@/features/auth/useAuth'

export default function AccountStatusPage({ variant }: { variant: 'pending' | 'error' }) {
  const { t } = useTranslation()
  const { user, signOut, refreshProfile } = useAuth()

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f5f4ef] p-4">
      <div className="absolute right-4 top-4">
        <LanguageSwitcher />
      </div>
      <Card className="w-full max-w-md text-center">
        <h1 className="text-xl font-bold">{t(`auth.${variant}.title`)}</h1>
        <p className="mt-2 text-sm text-slate-600">{t(`auth.${variant}.message`)}</p>
        {user?.email && <p className="mt-3 text-sm font-medium text-slate-800">{user.email}</p>}
        <div className="mt-6 flex justify-center gap-3">
          <Button variant="secondary" onClick={() => void refreshProfile()}>
            {t('auth.retry')}
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>
            {t('auth.logout')}
          </Button>
        </div>
      </Card>
    </div>
  )
}
