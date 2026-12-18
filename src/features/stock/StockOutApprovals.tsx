import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, X } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import { useAuth } from '@/features/auth/useAuth'
import {
  useApproveStockOut,
  useRejectStockOut,
  useStockOutRequests,
  type StockOutRequest,
  type StockOutStatus,
} from '@/features/stock/api'
import { formatDateTime } from '@/lib/dates'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'

export function StockOutApprovals() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isManagerUp = profile?.role === 'admin' || profile?.role === 'manager'

  const [statusFilter, setStatusFilter] = useState<StockOutStatus | ''>('pending')
  const [actionError, setActionError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [rejectTarget, setRejectTarget] = useState<StockOutRequest | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const requests = useStockOutRequests(statusFilter)
  const approve = useApproveStockOut()
  const reject = useRejectStockOut()
  const rows = requests.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-[#6b7280]">{t('stock.approvals.subtitle')}</p>
        <div className="w-48">
          <Select
            label={t('common.status')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StockOutStatus | '')}
          >
            <option value="">{t('common.all')}</option>
            <option value="pending">{t('stock.approvals.pending')}</option>
            <option value="approved">{t('stock.approvals.approved')}</option>
            <option value="rejected">{t('stock.approvals.rejected')}</option>
          </Select>
        </div>
      </div>

      {flash && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {flash}
        </p>
      )}
      {actionError && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          {t(actionError)}
        </p>
      )}

      {requests.isPending && (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      )}

      {requests.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-rose-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void requests.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {requests.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-[#6b7280]">{t('stock.approvals.empty')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
          <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
            <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase tracking-wide text-[#4b5563]">
              <tr>
                <th className="px-3 py-2.5">{t('stock.product')}</th>
                <th className="px-3 py-2.5 text-right">{t('pos.receipt.qty')}</th>
                <th className="px-3 py-2.5">{t('stock.reason')}</th>
                <th className="px-3 py-2.5">{t('stock.approvals.requestedBy')}</th>
                <th className="px-3 py-2.5">{t('stock.approvals.whoApproval')}</th>
                {isManagerUp && (
                  <th className="px-3 py-2.5 text-right">{t('cashbook.cols.actions')}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edeae2]">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[#1f2937]">
                      {localName(r.product_name, r.product_name_km, lang)}
                    </div>
                    <div className="font-mono text-xs text-[#6b7280]">{r.sku}</div>
                    {r.serials && r.serials.length > 0 && (
                      <div className="mt-1 font-mono text-xs text-[#4b5563]">
                        {r.serials.join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-rose-700">
                    -{r.quantity} {r.unit}
                  </td>
                  <td className="px-3 py-2.5">
                    <div>{t(`stock.reasons.${r.reason}`)}</div>
                    {r.note && <div className="text-xs text-[#6b7280]">{r.note}</div>}
                    {r.rejection_reason && (
                      <div className="mt-0.5 text-xs text-rose-700">
                        {t('stock.approvals.rejectReason')}: {r.rejection_reason}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-[#4b5563]">
                    <div>{r.requested_by_name ?? '—'}</div>
                    <div className="text-[#6b7280]">{formatDateTime(r.requested_at, lang)}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    {r.status === 'pending' ? (
                      <Badge tone="amber">{t('stock.approvals.pending')}</Badge>
                    ) : r.status === 'approved' ? (
                      <div>
                        <Badge tone="green">{r.approved_by_name ?? t('stock.approvals.approved')}</Badge>
                        {r.approved_at && (
                          <div className="mt-0.5 text-xs text-[#6b7280]">
                            {formatDateTime(r.approved_at, lang)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div>
                        <Badge tone="red">
                          {t('stock.approvals.rejectedBy', { name: r.approved_by_name ?? '—' })}
                        </Badge>
                      </div>
                    )}
                  </td>
                  {isManagerUp && (
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      {r.status === 'pending' && (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={approve.isPending || reject.isPending}
                            onClick={() => {
                              setActionError(null)
                              setFlash(null)
                              approve.mutate(r.id, {
                                onSuccess: () => setFlash(t('stock.approvals.approvedMsg')),
                                onError: (err) => setActionError(errorKey(err)),
                              })
                            }}
                          >
                            <Check className="size-3.5 text-emerald-700" />
                            {t('stock.approvals.approve')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={approve.isPending || reject.isPending}
                            onClick={() => {
                              setActionError(null)
                              setFlash(null)
                              setRejectReason('')
                              setRejectTarget(r)
                            }}
                          >
                            <X className="size-3.5 text-rose-600" />
                            <span className="text-rose-700">{t('stock.approvals.reject')}</span>
                          </Button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title={t('stock.approvals.rejectTitle')}
      >
        {rejectTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#4b5563]">
              {localName(rejectTarget.product_name, rejectTarget.product_name_km, lang)} (
              -{rejectTarget.quantity} {rejectTarget.unit})
            </p>
            <Textarea
              label={t('stock.approvals.rejectReason')}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={2}
              maxLength={500}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRejectTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                loading={reject.isPending}
                onClick={() => {
                  reject.mutate(
                    { requestId: rejectTarget.id, reason: emptyToNull(rejectReason) },
                    {
                      onSuccess: () => {
                        setRejectTarget(null)
                        setFlash(t('stock.approvals.rejectedMsg'))
                      },
                      onError: (err) => {
                        setRejectTarget(null)
                        setActionError(errorKey(err))
                      },
                    },
                  )
                }}
              >
                {t('stock.approvals.reject')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
