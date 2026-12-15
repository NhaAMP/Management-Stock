import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, Printer, RotateCcw } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import { useAuth } from '@/features/auth/useAuth'
import { formatMoney, type Currency } from '@/lib/currency'
import { formatDate, formatDateTime } from '@/lib/dates'
import { errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { minorToAmount, parseMinor } from '@/lib/money'
import {
  useAddSalePayment,
  useCreateSaleReturn,
  useSaleDetail,
  useVoidSale,
  type PaymentMethod,
} from './api'
import { PrintableReceipt, type ReceiptFormat } from './PrintableReceipt'

interface Props {
  saleId: string | null
  onClose: () => void
}

export function SaleDetailModal({ saleId, onClose }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isManagerUp = profile?.role === 'admin' || profile?.role === 'manager'
  const detail = useSaleDetail(saleId)
  const d = detail.data

  const [amount, setAmount] = useState('')
  const [payCurrency, setPayCurrency] = useState<Currency>('USD')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [error, setError] = useState<string | null>(null)
  const [printFormat, setPrintFormat] = useState<ReceiptFormat>('80mm')

  const [actionMode, setActionMode] = useState<'none' | 'void' | 'return'>('none')
  const [voidReason, setVoidReason] = useState('')
  const [returnItemId, setReturnItemId] = useState('')
  const [returnQty, setReturnQty] = useState('1')
  const [returnReason, setReturnReason] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  const addPayment = useAddSalePayment(saleId)
  const voidSale = useVoidSale(saleId)
  const createReturn = useCreateSaleReturn(saleId)

  const triggerPrint = (fmt: ReceiptFormat) => {
    setPrintFormat(fmt)
    setTimeout(() => window.print(), 50)
  }

  const submitPayment = () => {
    if (!d) return
    const minor = parseMinor(amount, payCurrency)
    if (minor === null || minor <= 0) {
      setError('purchases.amountInvalid')
      return
    }
    setError(null)
    addPayment.mutate(
      {
        amount: minorToAmount(minor, payCurrency),
        currency: payCurrency,
        method,
      },
      {
        onSuccess: () => {
          setAmount('')
          setError(null)
        },
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  const balance = d ? d.total_amount - d.paid_amount : 0

  return (
    <Modal open={!!saleId} onClose={onClose} title={d?.sale_no ?? t('sales.details')}>
      {detail.isPending && (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      )}
      {detail.isError && <p className="text-sm text-red-700">{t('common.loadError')}</p>}

      {d && (
        <>
          <div className="space-y-5 print:hidden">
            <div className="flex flex-wrap justify-between gap-2">
              {isManagerUp && d.status === 'completed' ? (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setActionError(null)
                      setReturnItemId(d.items[0]?.id ?? '')
                      setActionMode(actionMode === 'return' ? 'none' : 'return')
                    }}
                  >
                    <RotateCcw className="size-4" />
                    {t('sales.returnItems')}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setActionError(null)
                      setActionMode(actionMode === 'void' ? 'none' : 'void')
                    }}
                  >
                    <Ban className="size-4" />
                    {t('sales.voidSale')}
                  </Button>
                </div>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => triggerPrint('80mm')}>
                  <Printer className="size-4" />
                  {t('pos.print80mm')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => triggerPrint('a4')}>
                  <Printer className="size-4" />
                  {t('pos.printA4')}
                </Button>
              </div>
            </div>

            {actionMode === 'void' && (
              <div className="space-y-3 rounded-lg border border-red-200 bg-red-50/50 p-3">
                <Textarea
                  label={t('cashbook.voidReasonLabel')}
                  placeholder={t('sales.voidPlaceholder')}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  rows={2}
                  maxLength={500}
                />
                {actionError && <p className="text-sm text-red-700">{t(actionError)}</p>}
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setActionMode('none')}>
                    {t('common.cancel')}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={voidSale.isPending}
                    onClick={() => {
                      if (!voidReason.trim()) return setActionError('cashbook.voidReasonRequired')
                      setActionError(null)
                      voidSale.mutate(voidReason.trim(), {
                        onSuccess: () => {
                          setVoidReason('')
                          setActionMode('none')
                        },
                        onError: (err) => setActionError(errorKey(err)),
                      })
                    }}
                  >
                    {voidSale.isPending ? t('common.saving') : t('sales.confirmVoid')}
                  </Button>
                </div>
              </div>
            )}

            {actionMode === 'return' && (
              <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Select
                      label={t('sales.returnItem')}
                      value={returnItemId}
                      onChange={(e) => setReturnItemId(e.target.value)}
                    >
                      {d.items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.product ? localName(it.product.name, it.product.name_km, lang) : it.id} ({it.quantity})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Input
                    type="number"
                    min={1}
                    label={t('pos.receipt.qty')}
                    value={returnQty}
                    onChange={(e) => setReturnQty(e.target.value)}
                  />
                </div>
                <Textarea
                  label={t('sales.returnReason')}
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  rows={2}
                  maxLength={500}
                />
                {actionError && <p className="text-sm text-red-700">{t(actionError)}</p>}
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setActionMode('none')}>
                    {t('common.cancel')}
                  </Button>
                  <Button
                    size="sm"
                    disabled={createReturn.isPending}
                    onClick={() => {
                      const qty = Number(returnQty)
                      if (!returnItemId || !Number.isInteger(qty) || qty < 1) {
                        return setActionError('errors.invalidAmount')
                      }
                      if (!returnReason.trim()) return setActionError('cashbook.voidReasonRequired')
                      setActionError(null)
                      createReturn.mutate(
                        {
                          items: [{ sale_item_id: returnItemId, quantity: qty }],
                          reason: returnReason.trim(),
                          idempotencyKey: crypto.randomUUID(),
                        },
                        {
                          onSuccess: () => {
                            setReturnReason('')
                            setActionMode('none')
                          },
                          onError: (err) => setActionError(errorKey(err)),
                        },
                      )
                    }}
                  >
                    {createReturn.isPending ? t('common.saving') : t('sales.confirmReturn')}
                  </Button>
                </div>
              </div>
            )}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="text-xs text-slate-500">{t('pos.customer')}</div>
              <div className="font-medium">
                {d.customer ? `${d.customer.name}${d.customer.phone ? ` (${d.customer.phone})` : ''}` : t('pos.walkIn')}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('purchases.date')}</div>
              <div className="font-medium">{formatDate(d.sale_date, lang)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('pos.saleType')}</div>
              <div className="font-medium">
                {t(`pos.types.${d.sale_type}`)} · {d.currency} ({t('purchases.rateUsed', { rate: d.exchange_rate })})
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

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {t('purchases.items')}
            </h3>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {d.items.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {it.product ? localName(it.product.name, it.product.name_km, lang) : '—'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {it.quantity} {it.product?.unit ?? ''} × {formatMoney(it.unit_price, d.currency, lang)}
                      {it.income_code ? ` · ${it.income_code}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 font-semibold">
                    {formatMoney(it.line_total, d.currency, lang)}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">{t('purchases.subtotal')}</span>
              <span>{formatMoney(d.subtotal, d.currency, lang)}</span>
            </div>
            {d.discount_amount > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">{t('purchases.discount')}</span>
                <span>-{formatMoney(d.discount_amount, d.currency, lang)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold">
              <span>{t('purchases.total')}</span>
              <span>{formatMoney(d.total_amount, d.currency, lang)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">{t('purchases.paid')}</span>
              <span>{formatMoney(d.paid_amount, d.currency, lang)}</span>
            </div>
            {balance > 0 && (
              <div className="flex justify-between font-semibold text-red-700">
                <span>{t('purchases.balance')}</span>
                <span>{formatMoney(balance, d.currency, lang)}</span>
              </div>
            )}
            {d.change_amount > 0 && d.change_currency && (
              <div className="flex justify-between text-blue-700">
                <span>{t('pos.change')}</span>
                <span>{formatMoney(d.change_amount, d.change_currency, lang)}</span>
              </div>
            )}
          </div>

          {d.payments.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t('purchases.payments')}
              </h3>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                {d.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-3 py-2">
                    <div>
                      <span className="font-medium">{t(`purchases.methods.${p.method}`)}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        {formatDateTime(p.paid_at, lang)}
                      </span>
                    </div>
                    <span className="font-semibold">
                      {formatMoney(p.amount, p.currency, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {d.status === 'completed' && balance > 0 && (
            <div className="space-y-3 rounded-lg border border-slate-200 p-3">
              <h3 className="text-sm font-semibold">{t('purchases.addPayment')}</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Input
                  label={t('purchases.amount', { currency: payCurrency })}
                  inputMode={payCurrency === 'KHR' ? 'numeric' : 'decimal'}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                <Select
                  label={t('purchases.currency')}
                  value={payCurrency}
                  onChange={(e) => setPayCurrency(e.target.value as Currency)}
                >
                  <option value="USD">USD</option>
                  <option value="KHR">KHR</option>
                </Select>
                <Select
                  label={t('purchases.method')}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                >
                  <option value="cash">{t('purchases.methods.cash')}</option>
                  <option value="bank">{t('purchases.methods.bank')}</option>
                  <option value="other">{t('purchases.methods.other')}</option>
                </Select>
              </div>
              {error && <p className="text-sm text-red-700">{t(error)}</p>}
              <Button onClick={submitPayment} disabled={addPayment.isPending}>
                {addPayment.isPending ? t('common.saving') : t('purchases.recordPayment')}
              </Button>
            </div>
          )}
          </div>

          <div className="hidden print:block">
            <PrintableReceipt sale={d} format={printFormat} />
          </div>
        </>
      )}
    </Modal>
  )
}
