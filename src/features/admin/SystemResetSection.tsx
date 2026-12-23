import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  Archive,
  Download,
  History,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/auth/useAuth'
import {
  downloadSystemBackupJson,
  useCreateSystemBackup,
  useExecuteSystemReset,
  useRestoreSystemBackup,
  useSystemBackups,
  useSystemResetAuditLogs,
  type ResetOption,
  type SystemBackupRow,
} from '@/features/admin/resetApi'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/dates'
import { errorKey } from '@/lib/errors'

const RESET_OPTIONS: {
  id: ResetOption
  badgeTone: 'amber' | 'red'
  deleteKeys: string[]
  preserveKey: string
}[] = [
  {
    id: 'option_a',
    badgeTone: 'amber',
    deleteKeys: ['sales', 'purchases', 'payments', 'movements', 'cashbookShifts'],
    preserveKey: 'option_a',
  },
  {
    id: 'option_b',
    badgeTone: 'amber',
    deleteKeys: ['sales', 'purchases', 'payments', 'movements', 'zeroStock', 'cashbookShifts'],
    preserveKey: 'option_b',
  },
  {
    id: 'option_c',
    badgeTone: 'red',
    deleteKeys: [
      'products',
      'categoriesBrands',
      'customersSuppliers',
      'sales',
      'purchases',
      'movements',
      'cashbookShifts',
    ],
    preserveKey: 'option_c',
  },
]

export function SystemResetCardsSection() {
  const { t } = useTranslation()
  const { user, profile } = useAuth()
  const [resetModal, setResetModal] = useState<ResetOption | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  if (profile?.role !== 'admin') return null

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-[#0f766e]">
            {t('systemReset.breadcrumb')}
          </div>
          <h2 className="mt-0.5 text-xl font-bold text-[#1f2937]">{t('systemReset.title')}</h2>
          <p className="mt-1 text-sm text-[#6b7280]">{t('systemReset.subtitle')}</p>
        </div>
        <Link to="/settings/backups">
          <Button variant="secondary" size="sm">
            <Archive className="size-4" />
            {t('systemReset.backupsTitle')}
          </Button>
        </Link>
      </div>

      {flash && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {flash}
        </p>
      )}

      {/* Three equal-height Reset Option Cards */}
      <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
        {RESET_OPTIONS.map((opt) => {
          const isFull = opt.id === 'option_c'
          return (
            <Card
              key={opt.id}
              title={
                <div className="flex items-center justify-between gap-2">
                  <span className={cn('font-semibold', isFull && 'text-rose-900')}>
                    {t(`systemReset.options.${opt.id}.title`)}
                  </span>
                  <Badge tone={opt.badgeTone}>{t(`systemReset.options.${opt.id}.badge`)}</Badge>
                </div>
              }
              className={cn(
                'flex h-full flex-col',
                isFull && 'border-rose-300 bg-rose-50/25',
              )}
            >
              <div className="flex flex-1 flex-col gap-3.5 text-sm">
                <p className="min-h-[3rem] text-[#4b5563]">
                  {t(`systemReset.options.${opt.id}.desc`)}
                </p>

                <div className="rounded-lg border border-rose-200 bg-rose-50/75 p-3 text-xs text-rose-900">
                  <div className="font-semibold">{t('systemReset.willDelete')}:</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    {opt.deleteKeys.map((k) => (
                      <li key={k}>{t(`systemReset.deleteItems.${k}`)}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/75 p-3 text-xs text-emerald-900">
                  <div className="font-semibold">{t('systemReset.preserved')}:</div>
                  <p className="mt-1 leading-relaxed">
                    {t(`systemReset.preserveItems.${opt.preserveKey}`)}
                  </p>
                </div>

                <div className="mt-auto pt-2">
                  <Button
                    variant={isFull ? 'danger' : 'secondary'}
                    className="w-full"
                    onClick={() => {
                      setFlash(null)
                      setResetModal(opt.id)
                    }}
                  >
                    <Trash2 className="size-4" />
                    {t(`systemReset.options.${opt.id}.button`)}
                  </Button>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      <ResetConfirmModal
        option={resetModal}
        adminEmail={user?.email ?? ''}
        onClose={() => setResetModal(null)}
        onCompleted={(opt) => {
          setResetModal(null)
          setFlash(t('systemReset.resetDone', { option: t(`systemReset.options.${opt}.title`) }))
        }}
      />
    </div>
  )
}

export function BackupRestoreSection() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { user, profile } = useAuth()

  const backups = useSystemBackups()
  const auditLogs = useSystemResetAuditLogs()
  const createBackup = useCreateSystemBackup()

  const [restoreTarget, setRestoreTarget] = useState<SystemBackupRow | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  if (profile?.role !== 'admin') return null

  const handleManualBackup = async () => {
    setFlash(null)
    setErrMsg(null)
    try {
      await createBackup.mutateAsync('Manual backup')
      setFlash(t('systemReset.backupCreated'))
    } catch (err) {
      setErrMsg(t(errorKey(err)))
    }
  }

  const handleDownload = async (id: string) => {
    setErrMsg(null)
    setDownloadingId(id)
    try {
      await downloadSystemBackupJson(id)
    } catch (err) {
      setErrMsg(t(errorKey(err)))
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="space-y-6 pb-6">
      {flash && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {flash}
        </p>
      )}
      {errMsg && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {errMsg}
        </p>
      )}

      <Card
        title={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <Archive className="size-4 text-[#0f766e]" />
              {t('systemReset.backupsTitle')}
            </span>
            <Button
              variant="secondary"
              size="sm"
              loading={createBackup.isPending}
              onClick={() => void handleManualBackup()}
            >
              {t('systemReset.createBackup')}
            </Button>
          </div>
        }
      >
        <p className="mb-4 text-xs text-[#6b7280]">{t('systemReset.backupsHint')}</p>

        {backups.isPending && (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}

        {backups.data && backups.data.length === 0 && (
          <p className="py-4 text-center text-sm text-[#6b7280]">{t('systemReset.noBackups')}</p>
        )}

        {backups.data && backups.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
              <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase text-[#4b5563]">
                <tr>
                  <th className="px-3 py-2.5">{t('systemReset.backupLabel')}</th>
                  <th className="px-3 py-2.5">{t('systemReset.createdAt')}</th>
                  <th className="px-3 py-2.5">{t('systemReset.checksum')}</th>
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edeae2]">
                {backups.data.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-[#1f2937]">{b.label}</div>
                      <div className="text-xs text-[#6b7280]">
                        {b.created_by ?? '—'} ·{' '}
                        {t('systemReset.backupCounts', {
                          products: b.row_counts?.products ?? 0,
                          sales: b.row_counts?.sales ?? 0,
                          purchases: b.row_counts?.purchases ?? 0,
                        })}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#4b5563]">
                      {formatDateTime(b.created_at, lang)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-[#6b7280]">
                      {b.checksum.slice(0, 12)}…
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={downloadingId === b.id}
                          onClick={() => void handleDownload(b.id)}
                        >
                          <Download className="size-3.5" />
                          {t('systemReset.download')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setFlash(null)
                            setErrMsg(null)
                            setRestoreTarget(b)
                          }}
                        >
                          <RotateCcw className="size-3.5 text-[#0f766e]" />
                          {t('systemReset.restore')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title={
          <span className="inline-flex items-center gap-2">
            <History className="size-4 text-[#0f766e]" />
            {t('systemReset.auditTitle')}
          </span>
        }
      >
        {auditLogs.isPending && (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}
        {auditLogs.data && auditLogs.data.length === 0 && (
          <p className="py-4 text-center text-sm text-[#6b7280]">{t('systemReset.noAudit')}</p>
        )}
        {auditLogs.data && auditLogs.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
              <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase text-[#4b5563]">
                <tr>
                  <th className="px-3 py-2.5">{t('systemReset.action')}</th>
                  <th className="px-3 py-2.5">{t('systemReset.performedBy')}</th>
                  <th className="px-3 py-2.5">{t('systemReset.createdAt')}</th>
                  <th className="px-3 py-2.5">{t('systemReset.summary')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edeae2]">
                {auditLogs.data.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <Badge
                        tone={
                          l.action === 'option_c'
                            ? 'red'
                            : l.action === 'restore' || l.action === 'backup'
                              ? 'blue'
                              : 'amber'
                        }
                      >
                        {t(`systemReset.auditActions.${l.action}`)}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#374151]">
                      {l.performed_by ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#6b7280]">
                      {formatDateTime(l.performed_at, lang)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-[#4b5563]">
                      {Object.entries(l.summary ?? {})
                        .filter(([, v]) => Number(v) > 0)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(', ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <RestoreConfirmModal
        backup={restoreTarget}
        adminEmail={user?.email ?? ''}
        onClose={() => setRestoreTarget(null)}
        onCompleted={() => {
          setRestoreTarget(null)
          setFlash(t('systemReset.restoreDone'))
        }}
      />
    </div>
  )
}

function ResetConfirmModal({
  option,
  adminEmail,
  onClose,
  onCompleted,
}: {
  option: ResetOption | null
  adminEmail: string
  onClose: () => void
  onCompleted: (opt: ResetOption) => void
}) {
  const { t } = useTranslation()
  return (
    <Modal
      open={!!option}
      onClose={onClose}
      title={option ? t(`systemReset.options.${option}.title`) : ''}
    >
      {option && (
        <ResetConfirmForm
          key={option}
          option={option}
          adminEmail={adminEmail}
          onClose={onClose}
          onCompleted={onCompleted}
        />
      )}
    </Modal>
  )
}

function ResetConfirmForm({
  option,
  adminEmail,
  onClose,
  onCompleted,
}: {
  option: ResetOption
  adminEmail: string
  onClose: () => void
  onCompleted: (opt: ResetOption) => void
}) {
  const { t } = useTranslation()
  const execute = useExecuteSystemReset()
  const [password, setPassword] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const spec = RESET_OPTIONS.find((o) => o.id === option)!

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!password) {
      setError(t('auth.passwordRequired'))
      return
    }
    if (confirmText.trim() !== 'RESET') {
      setError(t('systemReset.typeResetError'))
      return
    }
    try {
      await execute.mutateAsync({
        option,
        confirm: confirmText.trim(),
        email: adminEmail,
        password,
      })
      onCompleted(option)
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      setError(msg === 'INVALID_PASSWORD' ? t('systemReset.wrongPassword') : t(errorKey(err)))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-700" />
        <div>
          <div className="font-semibold">{t('systemReset.finalWarningTitle')}</div>
          <p className="mt-0.5 text-xs">{t('systemReset.finalWarningBody')}</p>
        </div>
      </div>

      <div className="rounded-lg border border-[#e6e2d8] bg-[#f5f4ef] p-3 text-xs text-[#374151]">
        <div className="font-semibold">{t('systemReset.willDelete')}:</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {spec.deleteKeys.map((k) => (
            <li key={k}>{t(`systemReset.deleteItems.${k}`)}</li>
          ))}
        </ul>
      </div>

      <Input
        label={t('systemReset.adminPassword')}
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        required
      />

      <Input
        label={t('systemReset.typeResetLabel')}
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        placeholder="RESET"
        autoComplete="off"
        required
      />

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          <ShieldAlert className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="danger" loading={execute.isPending}>
          {t('systemReset.confirmResetBtn')}
        </Button>
      </div>
    </form>
  )
}

function RestoreConfirmModal({
  backup,
  adminEmail,
  onClose,
  onCompleted,
}: {
  backup: SystemBackupRow | null
  adminEmail: string
  onClose: () => void
  onCompleted: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal open={!!backup} onClose={onClose} title={t('systemReset.restoreTitle')}>
      {backup && (
        <RestoreConfirmForm
          key={backup.id}
          backup={backup}
          adminEmail={adminEmail}
          onClose={onClose}
          onCompleted={onCompleted}
        />
      )}
    </Modal>
  )
}

function RestoreConfirmForm({
  backup,
  adminEmail,
  onClose,
  onCompleted,
}: {
  backup: SystemBackupRow
  adminEmail: string
  onClose: () => void
  onCompleted: () => void
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const restore = useRestoreSystemBackup()
  const [password, setPassword] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!password) {
      setError(t('auth.passwordRequired'))
      return
    }
    if (confirmText.trim() !== 'RESTORE') {
      setError(t('systemReset.typeRestoreError'))
      return
    }
    try {
      await restore.mutateAsync({
        backupId: backup.id,
        confirm: confirmText.trim(),
        email: adminEmail,
        password,
      })
      onCompleted()
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      setError(msg === 'INVALID_PASSWORD' ? t('systemReset.wrongPassword') : t(errorKey(err)))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-lg bg-[#efede6] p-3 text-xs text-[#374151]">
        <div className="font-semibold text-[#1f2937]">{backup.label}</div>
        <div className="mt-0.5">{formatDateTime(backup.created_at, lang)}</div>
        <div className="mt-1 font-mono text-[11px] text-[#6b7280]">
          SHA-256: {backup.checksum.slice(0, 24)}…
        </div>
      </div>

      <p className="text-xs text-[#6b7280]">{t('systemReset.restoreWarning')}</p>

      <Input
        label={t('systemReset.adminPassword')}
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        required
      />

      <Input
        label={t('systemReset.typeRestoreLabel')}
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        placeholder="RESTORE"
        autoComplete="off"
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
        <Button type="submit" loading={restore.isPending}>
          {t('systemReset.restore')}
        </Button>
      </div>
    </form>
  )
}
