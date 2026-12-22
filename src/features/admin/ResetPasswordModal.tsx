import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { useAdminResetPassword, type UserProfileRow } from '@/features/admin/api'

interface Props {
  target: UserProfileRow | null
  onClose: () => void
  onSaved: () => void
}

export function ResetPasswordModal({ target, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={!!target} onClose={onClose} title={t('users.resetPasswordTitle')}>
      {target && (
        <ResetPasswordForm
          key={target.id}
          target={target}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Modal>
  )
}

function ResetPasswordForm({
  target,
  onClose,
  onSaved,
}: {
  target: UserProfileRow
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const reset = useAdminResetPassword()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)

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
    try {
      await reset.mutateAsync({ user_id: target.id, password })
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.unknown'))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg bg-[#efede6] p-3 text-sm text-[#374151]">
        <div className="font-medium">{target.full_name || target.email}</div>
        {target.email && <div className="text-xs text-[#6b7280]">{target.email}</div>}
      </div>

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

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={reset.isPending}>
          {t('users.resetPassword')}
        </Button>
      </div>
    </form>
  )
}
