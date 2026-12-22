import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { useAuth } from '@/features/auth/useAuth'
import { supabase } from '@/lib/supabase'

const schema = z.object({
  email: z.string().trim().min(1, 'auth.emailRequired').email('auth.emailInvalid'),
  password: z.string().min(1, 'auth.passwordRequired'),
})
type FormValues = z.infer<typeof schema>

export default function LoginPage() {
  const { t } = useTranslation()
  const { session, loading, signIn } = useAuth()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)
  const [forgotMode, setForgotMode] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotSent, setForgotSent] = useState(false)
  const [forgotError, setForgotError] = useState<string | null>(null)
  const [forgotLoading, setForgotLoading] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  const from =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/'

  if (loading) return <Spinner fullPage />
  if (session) return <Navigate to={from} replace />

  const onSubmit = async (values: FormValues) => {
    setFormError(null)
    try {
      await signIn(values.email, values.password)
    } catch (err) {
      const code = err instanceof Error ? err.message : ''
      setFormError(code === 'INVALID_CREDENTIALS' ? 'auth.invalidCredentials' : 'auth.signInFailed')
    }
  }

  const onForgotSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setForgotError(null)
    setForgotSent(false)
    const trimmed = forgotEmail.trim()
    if (!trimmed || !trimmed.includes('@')) {
      setForgotError(t('auth.emailInvalid'))
      return
    }
    setForgotLoading(true)
    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: `${window.location.origin}/recovery`,
    })
    setForgotLoading(false)
    if (error) {
      setForgotError(error.message)
      return
    }
    setForgotSent(true)
  }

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
          <h1 className="text-2xl font-bold text-[#0f766e]">{t('app.name')}</h1>
          <p className="mt-1 text-sm text-[#6b7280]">{t('auth.subtitle')}</p>
        </div>

        <Card>
          {forgotMode ? (
            <form onSubmit={onForgotSubmit} noValidate className="space-y-4">
              <div className="text-sm font-semibold text-[#1f2937]">
                {t('auth.forgotPasswordTitle')}
              </div>
              <p className="text-xs text-[#6b7280]">{t('auth.forgotPasswordHint')}</p>
              <Input
                label={t('auth.email')}
                type="email"
                inputMode="email"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                required
              />
              {forgotSent && (
                <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                  {t('auth.resetEmailSent')}
                </p>
              )}
              {forgotError && (
                <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                  {forgotError}
                </p>
              )}
              <Button type="submit" className="w-full" loading={forgotLoading}>
                {t('auth.sendResetLink')}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setForgotMode(false)
                  setForgotSent(false)
                  setForgotError(null)
                }}
                className="w-full text-center text-xs font-medium text-[#0f766e] hover:underline"
              >
                {t('auth.backToLogin')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
              <Input
                label={t('auth.email')}
                type="email"
                autoComplete="username"
                inputMode="email"
                error={errors.email?.message && t(errors.email.message)}
                {...register('email')}
              />
              <Input
                label={t('auth.password')}
                type="password"
                autoComplete="current-password"
                error={errors.password?.message && t(errors.password.message)}
                {...register('password')}
              />

              {formError && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {t(formError)}
                </p>
              )}

              <Button type="submit" className="w-full" loading={isSubmitting}>
                {isSubmitting ? t('auth.signingIn') : t('auth.login')}
              </Button>

              <button
                type="button"
                onClick={() => setForgotMode(true)}
                className="w-full text-center text-xs font-medium text-[#0f766e] hover:underline"
              >
                {t('auth.forgotPassword')}
              </button>
            </form>
          )}
        </Card>
      </div>
    </div>
  )
}
