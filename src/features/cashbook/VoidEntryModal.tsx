import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { errorKey } from '@/lib/errors'
import { useVoidEntry } from './api'

interface Props {
  kind: 'income' | 'expense'
  entryId: string | null
  summary: string
  onClose: () => void
}

export function VoidEntryModal({ kind, entryId, summary, onClose }: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={!!entryId} onClose={onClose} title={t('cashbook.voidTitle')}>
      {entryId && (
        <VoidEntryForm
          key={entryId}
          kind={kind}
          entryId={entryId}
          summary={summary}
          onClose={onClose}
        />
      )}
    </Modal>
  )
}

function VoidEntryForm({
  kind,
  entryId,
  summary,
  onClose,
}: {
  kind: 'income' | 'expense'
  entryId: string
  summary: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const voidMutation = useVoidEntry(kind)

  const submit = () => {
    const trimmed = reason.trim()
    if (!trimmed) {
      setError('cashbook.voidReasonRequired')
      return
    }
    setError(null)
    voidMutation.mutate(
      { id: entryId, reason: trimmed },
      {
        onSuccess: () => onClose(),
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        {t('cashbook.voidWarning')}
      </p>
      {summary && <p className="text-sm font-medium text-slate-800">{summary}</p>}

      <Textarea
        label={t('cashbook.voidReasonLabel')}
        placeholder={t('cashbook.voidReasonPlaceholder')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        rows={3}
      />

      {error && <p className="text-sm text-red-700">{t(error)}</p>}

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={voidMutation.isPending}>
          {t('common.cancel')}
        </Button>
        <Button variant="danger" onClick={submit} disabled={voidMutation.isPending}>
          {voidMutation.isPending ? t('common.saving') : t('cashbook.voidConfirm')}
        </Button>
      </div>
    </div>
  )
}
