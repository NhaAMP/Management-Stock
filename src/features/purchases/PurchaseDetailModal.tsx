import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { db } from '@/lib/db'
import { errorKey } from '@/lib/errors'
import { formatDate, formatDateTime } from '@/lib/dates'
import { formatMoney } from '@/lib/currency'
import { localName } from '@/lib/localized'
import { minorToAmount, parseMinor } from '@/lib/money'
import { usePurchaseDetail } from './api'

interface Props {
  purchaseId: string | null
  onClose: () => void
}

export function PurchaseDetailModal({ purchaseId, onClose }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const queryClient = useQueryClient()
  const detail = usePurchaseDetail(purchaseId)
  const d = detail.data

  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [error, setError] = useState<string | null>(null)

  const pay = useMutation({
    mutationFn: async (value: number) => {
      const { error: err } = await db.rpc('add_purchase_payment', {
        p_purchase_id: purchaseId,
        p_amount: value,
        p_method: method,
        p_note: null,
      })
      if (err) throw err
    },
    onSuccess: () => {
      setAmount('')
      setError(null)
      void queryClient.invalidateQueries({ queryKey: ['purchase', purchaseId] })
      void queryClient.invalidateQueries({ queryKey: ['purchases'] })
    },
    onError: (err) => setError(errorKey(err)),
  })

  const submitPayment = () => {
    if (!d) return
    const minor = parseMinor(amount, d.currency)
    const balanceMinor = Math.round(
      (d.total_amount - d.paid_amount) * (d.currency === 'USD' ? 100 : 1),
    )
    if (minor === null || minor <= 0) return setError('purchases.amountInvalid')
    if (minor > balanceMinor) return setError('errors.overpayment')
    setError(null)
    pay.mutate(minorToAmount(minor, d.currency))
  }

  const balance = d ? d.total_amount - d.paid_amount : 0

  return (
    <Modal open={!!purchaseId} onClose={onClose} title={d?.purchase_no ?? t('purchases.details')}>
      {detail.isPending && (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      )}
      {detail.isError && <p className="text-sm text-red-700">{t('common.loadError')}</p>}

      {d && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="text-xs text-slate-500">{t('purchases.supplier')}</div>
              <div className="font-medium">{d.supplier ?? t('purchases.noSupplier')}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('purchases.date')}</div>
              <div className="font-medium">{formatDate(d.purchase_date, lang)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('purchases.currency')}</div>
              <div className="font-medium">
                {d.currency} · {t('purchases.rateUsed', { rate: d.exchange_rate })}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('common.status')}</div>
              <Badge
                tone={
                  d.status === 'void'
                    ? 'slate'
                    : d.payment_status === 'paid'
                      ? 'green'
                      : d.payment_status === 'partial'
                        ? 'amber'
                        : 'red'
                }
              >
                {d.status === 'void' ? t('purchases.void') : t(`purchases.pay.${d.payment_status}`)}
              </Badge>
            </div>
          </div>

          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {d.items.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {i.product ? localName(i.product.name, i.product.name_km, lang) : '-'}
                  </div>
                  <div className="text-xs text-slate-500">
                    {i.quantity} × {formatMoney(i.unit_cost, d.currency, lang)}
                  </div>
                </div>
                <div className="shrink-0 font-medium">{formatMoney(i.line_total, d.currency, lang)}</div>
              </li>
            ))}
          </ul>

          <dl className="space-y-1 text-sm">
            <div className="flex justify-between">
              <dt>{t('purchases.subtotal')}</dt>
              <dd>{formatMoney(d.subtotal, d.currency, lang)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t('purchases.discount')}</dt>
              <dd>-{formatMoney(d.discount_amount, d.currency, lang)}</dd>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <dt>{t('purchases.total')}</dt>
              <dd>{formatMoney(d.total_amount, d.currency, lang)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t('purchases.paid')}</dt>
              <dd>{formatMoney(d.paid_amount, d.currency, lang)}</dd>
            </div>
            <div className="flex justify-between font-medium">
              <dt>{t('purchases.balance')}</dt>
              <dd>{formatMoney(balance, d.currency, lang)}</dd>
            </div>
          </dl>

          {d.payments.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">{t('purchases.payments')}</h3>
              <ul className="space-y-1 text-sm text-slate-600">
                {d.payments.map((p) => (
                  <li key={p.id} className="flex justify-between">
                    <span>
                      {formatDateTime(p.paid_at, lang)} · {t(`purchases.methods.${p.method}`)}
                    </span>
                    <span>{formatMoney(p.amount, p.currency, lang)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {d.note && <p className="text-sm text-slate-600">{d.note}</p>}

          {d.status === 'completed' && balance > 0 && (
            <div className="space-y-3 rounded-lg bg-slate-50 p-3">
              <h3 className="text-sm font-semibold">{t('purchases.addPayment')}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={t('purchases.amount', { currency: d.currency })}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                <Select
                  label={t('purchases.method')}
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                >
                  {['cash', 'bank', 'other'].map((m) => (
                    <option key={m} value={m}>
                      {t(`purchases.methods.${m}`)}
                    </option>
                  ))}
                </Select>
              </div>
              {error && (
                <p role="alert" className="text-sm text-red-700">
                  {t(error)}
                </p>
              )}
              <div className="flex justify-end">
                <Button loading={pay.isPending} onClick={submitPayment}>
                  {t('purchases.recordPayment')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
