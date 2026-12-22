import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/auth/useAuth'
import { supabase } from '@/lib/supabase'

export default function ResetPasswordPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, loading } = useAuth()

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hash = window.location.hash.replace(/^#/, '')
  const search = window.location.search.replace(/^\?/, '')
  const params = new URLSearchParams(hash || search)
  const errDesc = params.get('error_description')
  const errCode = params.get('error_code')
  const linkError =
    errDesc || errCode
      ? errDesc
        ? errDesc.replace(/\+/g, ' ')
        : t('auth.resetLinkExpired')
      : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < 6) {
      setError(t('users.passwordMin'))
      return
    }
    if (password !== confirm) {
      setError(t('auth.passwordMismatch'))
      return
    }
    setSaving(true)
    const { error: updateErr } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (updateErr) {
      setError(updateErr.message)
      return
    }
    setDone(true)
  }

  if (loading) return <Spinner fullPage />

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f5f4ef] p-4">
      <div className="absolute right-4 top-4">
        <LanguageSwitcher />
      </div>
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <img
            src="/logo.png"
            alt={t('app.name')}
            className="mx-auto mb-3 h-20 w-auto object-contain"
          />
          <h1 className="text-2xl font-bold text-[#0f766e]">{t('auth.resetPasswordTitle')}</h1>
        </div>

        <Card>
          {done ? (
            <div className="space-y-4 text-center">
              <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                {t('auth.passwordUpdated')}
              </p>
              <Button className="w-full" onClick={() => navigate('/', { replace: true })}>
                {t('common.backHome')}
              </Button>
            </div>
          ) : linkError || !session ? (
            <div className="space-y-4 text-center">
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                {linkError || t('auth.resetLinkExpired')}
              </p>
              <Link to="/login" className="inline-block text-sm font-medium text-[#0f766e] hover:underline">
                {t('auth.backToLogin')}
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label={t('auth.newPassword')}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('users.passwordHint')}
                autoComplete="new-password"
                minLength={6}
                required
              />
              <Input
                label={t('auth.confirmPassword')}
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                minLength={6}
                required
              />

              {error && (
                <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" loading={saving}>
                {t('auth.saveNewPassword')}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  )
}
