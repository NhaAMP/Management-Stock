import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Info, KeyRound, ShieldAlert, UserPlus } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { CreateUserModal } from '@/features/admin/CreateUserModal'
import { ResetPasswordModal } from '@/features/admin/ResetPasswordModal'
import { useUpdateUser, useUsers, type UserProfileRow } from '@/features/admin/api'
import { useAuth } from '@/features/auth/useAuth'
import type { AppRole } from '@/features/auth/types'
import { formatDateTime } from '@/lib/dates'
import { errorKey } from '@/lib/errors'

const ROLES: AppRole[] = ['admin', 'manager', 'staff', 'viewer']

export default function UsersPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile: me } = useAuth()
  const users = useUsers()
  const updateUser = useUpdateUser()
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [resetTarget, setResetTarget] = useState<UserProfileRow | null>(null)

  const handleUpdate = (u: UserProfileRow, nextRole: AppRole, nextActive: boolean) => {
    setError(null)
    setFlash(null)
    updateUser.mutate(
      { id: u.id, role: nextRole, is_active: nextActive },
      {
        onSuccess: () => setFlash(t('users.saved')),
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('users.title')}</h1>
          <p className="text-sm text-slate-600">{t('users.subtitle')}</p>
        </div>
        <Button
          onClick={() => {
            setError(null)
            setFlash(null)
            setCreateOpen(true)
          }}
        >
          <UserPlus className="size-4" />
          {t('users.addUser')}
        </Button>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-teal-700/20 bg-teal-50/70 p-4 text-sm text-teal-900">
        <Info className="mt-0.5 size-5 shrink-0 text-[#0f766e]" />
        <div>
          <div className="font-semibold">{t('users.supabaseNoteTitle')}</div>
          <p className="mt-0.5 text-xs text-teal-800">{t('users.supabaseNoteBody')}</p>
        </div>
      </div>

      {flash && (
        <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {flash}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          <ShieldAlert className="size-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}

      {users.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {users.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void users.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {users.data && (
        <div className="overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
          <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
            <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase tracking-wide text-[#4b5563]">
              <tr>
                <th className="px-4 py-3">{t('users.name')}</th>
                <th className="px-4 py-3">{t('users.email')}</th>
                <th className="px-4 py-3">{t('users.role')}</th>
                <th className="px-4 py-3">{t('common.status')}</th>
                <th className="px-4 py-3">{t('users.joined')}</th>
                <th className="px-4 py-3 text-right">{t('cashbook.cols.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.data.map((u) => {
                const isSelf = u.id === me?.id
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">
                      {u.full_name || '—'}
                      {isSelf && (
                        <span className="ml-2 text-xs text-slate-500">({t('users.you')})</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{u.email ?? '—'}</td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        disabled={updateUser.isPending}
                        onChange={(e) =>
                          handleUpdate(u, e.target.value as AppRole, u.is_active)
                        }
                        className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                        aria-label={t('users.role')}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {t(`roles.${r}`)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={u.is_active ? 'green' : 'amber'}>
                        {u.is_active ? t('common.active') : t('users.pendingApproval')}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                      {formatDateTime(u.created_at, lang)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setError(null)
                            setFlash(null)
                            setResetTarget(u)
                          }}
                          title={t('users.resetPassword')}
                        >
                          <KeyRound className="size-4" />
                          <span className="hidden sm:inline">{t('users.resetPassword')}</span>
                        </Button>
                        {!u.is_active ? (
                          <Button
                            size="sm"
                            disabled={updateUser.isPending}
                            onClick={() =>
                              handleUpdate(u, u.role === 'viewer' ? 'staff' : u.role, true)
                            }
                          >
                            <CheckCircle2 className="size-4" />
                            {t('users.approve')}
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={updateUser.isPending}
                            onClick={() => handleUpdate(u, u.role, false)}
                          >
                            {t('common.deactivate')}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <CreateUserModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => setFlash(t('users.created'))}
      />

      <ResetPasswordModal
        target={resetTarget}
        onClose={() => setResetTarget(null)}
        onSaved={() => setFlash(t('users.passwordResetDone'))}
      />
    </div>
  )
}
