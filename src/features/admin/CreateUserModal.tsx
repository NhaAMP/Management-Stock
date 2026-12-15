import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { useCreateUser } from '@/features/admin/api'
import type { AppRole } from '@/features/auth/types'

const ROLES: AppRole[] = ['admin', 'manager', 'staff', 'viewer']

interface Props {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

export function CreateUserModal({ open, onClose, onCreated }: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={open} onClose={onClose} title={t('users.addUserTitle')}>
      {open && <CreateUserForm onClose={onClose} onCreated={onCreated} />}
    </Modal>
  )
}

function CreateUserForm({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}) {
  const { t } = useTranslation()
  const createUser = useCreateUser()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<AppRole>('staff')
  const [isActive, setIsActive] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim()

    if (!trimmedName) {
      setError(t('users.nameRequired'))
      return
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError(t('users.emailRequired'))
      return
    }
    if (password.length < 6) {
      setError(t('users.passwordMin'))
      return
    }

    try {
      await createUser.mutateAsync({
        full_name: trimmedName,
        email: trimmedEmail,
        password,
        role,
        is_active: isActive,
      })
      onCreated()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.unknown'))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        label={t('users.name')}
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
        autoComplete="name"
        required
      />

      <Input
        label={t('users.email')}
        type="email"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="off"
        required
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t('users.password')}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('users.passwordHint')}
          autoComplete="new-password"
          minLength={6}
          required
        />

        <Select
          label={t('users.role')}
          value={role}
          onChange={(e) => setRole(e.target.value as AppRole)}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`roles.${r}`)}
            </option>
          ))}
        </Select>
      </div>

      <Checkbox
        label={t('users.activeOnCreate')}
        checked={isActive}
        onChange={(e) => setIsActive(e.target.checked)}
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
        <Button type="submit" loading={createUser.isPending}>
          {t('users.addUser')}
        </Button>
      </div>
    </form>
  )
}
