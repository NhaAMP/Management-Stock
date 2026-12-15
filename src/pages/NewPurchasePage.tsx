import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { ProductPicker, type PickerProduct } from '@/components/ProductPicker'
import { useSupplierOptions } from '@/features/parties/api'
import { useCurrentRate } from '@/features/currency/useCurrentRate'
import { formatMoney, type Currency } from '@/lib/currency'
import { todayPhnomPenh } from '@/lib/dates'
import { db } from '@/lib/db'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { minorToAmount, parseMinor } from '@/lib/money'

interface Line {
  key: string
  product: PickerProduct
  qty: string
  cost: string
  serialText: string
}

interface LineCalc {
  qty: number | null
  costMinor: number | null
  serials: string[]
  totalMinor: number
  errors: { qty?: string; cost?: string; serials?: string }
}

function calcLine(line: Line, currency: Currency): LineCalc {
  const errors: LineCalc['errors'] = {}
  const serials = line.product.track_serial
    ? line.serialText
        .split(/[\n,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    : []

  let qty: number | null
  if (line.product.track_serial) {
    qty = serials.length
    if (qty === 0) errors.serials = 'stock.serialsRequired'
    else if (qty !== new Set(serials).size) errors.serials = 'stock.serialsDuplicate'
    else if (serials.some((s) => s.length > 100)) errors.serials = 'stock.serialTooLong'
  } else {
    qty = /^\d{1,5}$/.test(line.qty.trim()) && Number(line.qty) > 0 ? Number(line.qty) : null
    if (qty === null) errors.qty = 'stock.quantityInvalid'
  }

  const costMinor = parseMinor(line.cost, currency)
  if (costMinor === null) errors.cost = 'purchases.costInvalid'

  const totalMinor = qty && costMinor !== null ? qty * costMinor : 0
  return { qty, costMinor, serials, totalMinor, errors }
}

export default function NewPurchasePage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const suppliers = useSupplierOptions()
  const rate = useCurrentRate()

  const [requestKey] = useState(() => crypto.randomUUID())

  const [supplierId, setSupplierId] = useState('')
  const [date, setDate] = useState(todayPhnomPenh())
  const [currency, setCurrency] = useState<Currency>('USD')
  const [lines, setLines] = useState<Line[]>([])
  const [discount, setDiscount] = useState('')
  const [paid, setPaid] = useState('')
  const [method, setMethod] = useState('cash')
  const [note, setNote] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const calcs = useMemo(() => lines.map((l) => calcLine(l, currency)), [lines, currency])
  const subtotal = calcs.reduce((sum, c) => sum + c.totalMinor, 0)
  const discountMinor = discount.trim() === '' ? 0 : parseMinor(discount, currency)
  const paidMinor = paid.trim() === '' ? 0 : parseMinor(paid, currency)
  const total = subtotal - (discountMinor ?? 0)

  const topErrors: Record<string, string> = {}
  if (lines.length === 0) topErrors.lines = 'purchases.noLines'
  if (discountMinor === null || discountMinor > subtotal) topErrors.discount = 'errors.invalidAmount'
  if (paidMinor === null || paidMinor > total) topErrors.paid = 'purchases.paidTooMuch'
  if (!date || date > todayPhnomPenh()) topErrors.date = 'errors.invalidDate'
  if (!rate.data) topErrors.rate = 'errors.rateMissing'
  const linesValid = calcs.every((c) => Object.keys(c.errors).length === 0)
  const canSubmit = Object.keys(topErrors).length === 0 && linesValid

  const money = (minor: number) => formatMoney(minorToAmount(minor, currency), currency, lang)

  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc('create_purchase', {
        p_supplier_id: supplierId || null,
        p_purchase_date: date,
        p_currency: currency,
        p_discount: minorToAmount(discountMinor ?? 0, currency),
        p_paid: minorToAmount(paidMinor ?? 0, currency),
        p_payment_method: method,
        p_note: emptyToNull(note),
        p_items: lines.map((l, i) => ({
          product_id: l.product.id,
          quantity: calcs[i].qty,
          unit_cost: minorToAmount(calcs[i].costMinor ?? 0, currency),
          serials: l.product.track_serial ? calcs[i].serials : null,
        })),
        p_idempotency_key: requestKey,
      })
      if (error) throw error
      return data as { purchase_id: string; purchase_no: string }
    },
    onSuccess: (data) => {
      for (const key of ['purchases', 'products', 'stock-movements', 'serials', 'picker']) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
      navigate('/purchases', { state: { created: data.purchase_no }, replace: true })
    },
    onError: (err) => setFormError(errorKey(err)),
  })

  const addProduct = (p: PickerProduct | null) => {
    if (!p) return
    if (lines.some((l) => l.product.id === p.id)) {
      setFormError('errors.duplicateProduct')
      return
    }
    setFormError(null)
    setLines((prev) => [
      ...prev,
      { key: crypto.randomUUID(), product: p, qty: '', cost: '', serialText: '' },
    ])
  }

  const updateLine = (key: string, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const changeCurrency = (c: Currency) => {
    setCurrency(c)
    setLines((prev) => prev.map((l) => ({ ...l, cost: '' })))
    setDiscount('')
    setPaid('')
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setShowErrors(true)
    setFormError(null)
    if (!canSubmit) return
    create.mutate()
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t('purchases.new')}</h1>
        <p className="text-sm text-slate-600">{t('purchases.newSubtitle')}</p>
      </div>

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              label={t('purchases.supplier')}
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              <option value="">{t('purchases.noSupplier')}</option>
              {(suppliers.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Input
              label={t('purchases.date')}
              type="date"
              max={todayPhnomPenh()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              error={showErrors && topErrors.date ? t(topErrors.date) : undefined}
            />
            <Select
              label={t('purchases.currency')}
              value={currency}
              onChange={(e) => changeCurrency(e.target.value as Currency)}
            >
              <option value="USD">USD ($)</option>
              <option value="KHR">KHR (៛)</option>
            </Select>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {rate.data
              ? t('purchases.rateNote', { rate: rate.data.toLocaleString('en-US') })
              : t('errors.rateMissing')}
          </p>
        </Card>

        <Card title={t('purchases.items')}>
          <div className="space-y-4">
            <ProductPicker label={t('purchases.addProduct')} value={null} onChange={addProduct} />

            {showErrors && topErrors.lines && (
              <p role="alert" className="text-sm text-red-600">
                {t(topErrors.lines)}
              </p>
            )}

            {lines.map((l, i) => {
              const c = calcs[i]
              return (
                <div key={l.key} className="space-y-3 rounded-lg border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {localName(l.product.name, l.product.name_km, lang)}
                      </div>
                      <div className="font-mono text-xs text-slate-500">{l.product.sku}</div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('purchases.removeLine')}
                      onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {l.product.track_serial ? (
                      <div className="sm:col-span-2">
                        <Textarea
                          label={t('stock.serialsIn')}
                          rows={4}
                          className="font-mono"
                          value={l.serialText}
                          onChange={(e) => updateLine(l.key, { serialText: e.target.value })}
                          error={showErrors && c.errors.serials ? t(c.errors.serials) : undefined}
                        />
                        <p className="mt-1 text-xs text-slate-500">
                          {t('stock.serialsCount', { count: c.serials.length })}
                        </p>
                      </div>
                    ) : (
                      <Input
                        label={t('stock.quantity')}
                        inputMode="numeric"
                        value={l.qty}
                        onChange={(e) => updateLine(l.key, { qty: e.target.value })}
                        error={showErrors && c.errors.qty ? t(c.errors.qty) : undefined}
                      />
                    )}
                    <Input
                      label={t('purchases.unitCost', { currency })}
                      inputMode="decimal"
                      value={l.cost}
                      onChange={(e) => updateLine(l.key, { cost: e.target.value })}
                      error={showErrors && c.errors.cost ? t(c.errors.cost) : undefined}
                    />
                  </div>
                  <div className="text-right text-sm font-medium">
                    {t('purchases.lineTotal')}: {money(c.totalMinor)}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>

        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input
              label={t('purchases.discountLabel', { currency })}
              inputMode="decimal"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              error={showErrors && topErrors.discount ? t(topErrors.discount) : undefined}
            />
            <Input
              label={t('purchases.paidNow', { currency })}
              inputMode="decimal"
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
              error={showErrors && topErrors.paid ? t(topErrors.paid) : undefined}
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
          <div className="mt-4">
            <Textarea
              label={t('stock.note')}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <dl className="mt-4 space-y-1 border-t border-slate-100 pt-4 text-sm">
            <div className="flex justify-between">
              <dt>{t('purchases.subtotal')}</dt>
              <dd>{money(subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t('purchases.discount')}</dt>
              <dd>-{money(discountMinor ?? 0)}</dd>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <dt>{t('purchases.total')}</dt>
              <dd>{money(Math.max(total, 0))}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t('purchases.balance')}</dt>
              <dd>{money(Math.max(total - (paidMinor ?? 0), 0))}</dd>
            </div>
          </dl>
        </Card>

        {formError && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {t(formError)}
          </p>
        )}

        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => navigate('/purchases')}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {create.isPending ? t('common.saving') : t('purchases.save')}
          </Button>
        </div>
      </form>
    </div>
  )
}
