import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import { ProductPicker, type PickerProduct } from '@/components/ProductPicker'
import { db } from '@/lib/db'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { useInStockSerials } from './api'

export type StockMode = 'in' | 'out'

const MONEY_RE = /^\d{1,12}(\.\d{1,4})?$/

function reasonsFor(mode: StockMode, product: PickerProduct | null, canOpening: boolean): string[] {
  if (mode === 'in') {
    return canOpening ? ['found', 'correction', 'other', 'opening'] : ['found', 'correction', 'other']
  }
  if (product?.track_serial) return ['damaged', 'returned_to_supplier']
  return ['damaged', 'lost', 'returned_to_supplier', 'correction', 'other']
}

interface Props {
  mode: StockMode
  canOpening: boolean
}

export function StockMovementForm({ mode, canOpening }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const queryClient = useQueryClient()

  const [product, setProduct] = useState<PickerProduct | null>(null)
  const [reason, setReason] = useState('')
  const [qty, setQty] = useState('')
  const [serialText, setSerialText] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [serialFilter, setSerialFilter] = useState('')
  const [cost, setCost] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const isSerial = !!product?.track_serial
  const reasons = reasonsFor(mode, product, canOpening)
  const effectiveReason = reasons.includes(reason) ? reason : reasons[0]
  const isOpening = mode === 'in' && effectiveReason === 'opening'

  const parsedSerials = useMemo(
    () =>
      serialText
        .split(/[\n,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
    [serialText],
  )
  const hasDuplicates = parsedSerials.length !== new Set(parsedSerials).size

  const serialsQuery = useInStockSerials(mode === 'out' && isSerial ? product!.id : null)
  const visibleSerials = useMemo(() => {
    const f = serialFilter.trim().toUpperCase()
    const all = serialsQuery.data ?? []
    return (f ? all.filter((s) => s.includes(f)) : all).slice(0, 200)
  }, [serialsQuery.data, serialFilter])

  const quantity = isSerial
    ? mode === 'in'
      ? parsedSerials.length
      : selected.length
    : Number(qty)

  const resetEntry = () => {
    setProduct(null)
    setQty('')
    setSerialText('')
    setSelected([])
    setSerialFilter('')
    setCost('')
    setNote('')
    setReason('')
    setErrors({})
  }

  const changeProduct = (p: PickerProduct | null) => {
    setProduct(p)
    setQty('')
    setSerialText('')
    setSelected([])
    setSerialFilter('')
    setErrors({})
  }

  const validate = (): Record<string, string> => {
    const errs: Record<string, string> = {}
    if (!product) {
      errs.product = 'stock.productRequired'
      return errs
    }
    if (isSerial) {
      if (mode === 'in') {
        if (parsedSerials.length === 0) errs.serials = 'stock.serialsRequired'
        else if (hasDuplicates) errs.serials = 'stock.serialsDuplicate'
        else if (parsedSerials.some((s) => s.length > 100)) errs.serials = 'stock.serialTooLong'
        else if (parsedSerials.length > 100000) errs.serials = 'stock.quantityInvalid'
      } else if (selected.length === 0) {
        errs.serials = 'stock.selectSerials'
      }
    } else if (!/^\d{1,5}$/.test(qty.trim()) || Number(qty) <= 0) {
      errs.qty = 'stock.quantityInvalid'
    } else if (mode === 'out' && Number(qty) > product.stock) {
      errs.qty = 'stock.exceedsStock'
    }
    if (isOpening && !MONEY_RE.test(cost.trim())) errs.cost = 'stock.costInvalid'
    if (note.length > 500) errs.note = 'products.tooLong'
    return errs
  }

  const record = useMutation({
    mutationFn: async () => {
      if (mode === 'out') {
        const { data, error } = await db.rpc('request_stock_out', {
          p_product_id: product!.id,
          p_quantity: quantity,
          p_reason: effectiveReason,
          p_serials: isSerial ? selected : null,
          p_note: emptyToNull(note),
        })
        if (error) throw error
        return { kind: 'request' as const, data }
      }
      const type = isOpening ? 'opening' : 'adjustment_in'
      const { data, error } = await db.rpc('record_stock_movement', {
        p_product_id: product!.id,
        p_movement_type: type,
        p_quantity: quantity,
        p_reason: effectiveReason,
        p_note: emptyToNull(note),
        p_serials: isSerial ? parsedSerials : null,
        p_unit_cost_usd: type === 'opening' ? Number(cost) : null,
      })
      if (error) throw error
      return { kind: 'movement' as const, data: data as { movement_id: string; balance_after: number } }
    },
    onSuccess: (res) => {
      if (res.kind === 'request') {
        setSuccess(
          t('stock.outRequested', {
            name: localName(product!.name, product!.name_km, lang),
            qty: quantity,
            unit: product!.unit,
          }),
        )
      } else {
        setSuccess(
          t('stock.saved', {
            name: localName(product!.name, product!.name_km, lang),
            balance: res.data.balance_after,
            unit: product!.unit,
          }),
        )
      }
      resetEntry()
      for (const key of [
        'products',
        'stock-movements',
        'stock-out-requests',
        'serials',
        'in-stock-serials',
        'picker',
        'dashboard',
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
    onError: (err) => setFormError(errorKey(err)),
  })

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setSuccess(null)
    setFormError(null)
    const errs = validate()
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    record.mutate()
  }

  const toggleSerial = (s: string) =>
    setSelected((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {success && (
          <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
            {success}
          </p>
        )}

        <ProductPicker
          label={t('stock.product')}
          value={product}
          onChange={changeProduct}
          error={errors.product && t(errors.product)}
        />

        {product && (
          <>
            <Select
              label={t('stock.reason')}
              value={effectiveReason}
              onChange={(e) => setReason(e.target.value)}
            >
              {reasons.map((r) => (
                <option key={r} value={r}>
                  {t(`stock.reasons.${r}`)}
                </option>
              ))}
            </Select>

            {!isSerial && (
              <Input
                label={t('stock.quantity')}
                inputMode="numeric"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                error={errors.qty && t(errors.qty)}
              />
            )}

            {isSerial && mode === 'in' && (
              <div className="space-y-1">
                <Textarea
                  label={t('stock.serialsIn')}
                  rows={6}
                  className="font-mono"
                  value={serialText}
                  onChange={(e) => setSerialText(e.target.value)}
                  error={errors.serials && t(errors.serials)}
                />
                <p className="text-xs text-slate-500">{t('stock.serialsInHint')}</p>
                <p className="text-sm font-medium text-slate-700">
                  {t('stock.serialsCount', { count: parsedSerials.length })}
                </p>
              </div>
            )}

            {isSerial && mode === 'out' && (
              <div className="space-y-2">
                <div className="text-sm font-medium text-slate-700">{t('stock.serialsOut')}</div>
                <Input
                  label={t('stock.serialFilter')}
                  value={serialFilter}
                  onChange={(e) => setSerialFilter(e.target.value)}
                />
                {serialsQuery.isPending && (
                  <div className="flex justify-center py-2">
                    <Spinner />
                  </div>
                )}
                {serialsQuery.isError && (
                  <p className="text-sm text-red-700">{t('common.loadError')}</p>
                )}
                {serialsQuery.data?.length === 0 && (
                  <p className="text-sm text-slate-500">{t('stock.noSerialsInStock')}</p>
                )}
                {visibleSerials.length > 0 && (
                  <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                    {visibleSerials.map((s) => (
                      <li key={s}>
                        <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                          <input
                            type="checkbox"
                            className="size-5 accent-blue-700"
                            checked={selected.includes(s)}
                            onChange={() => toggleSerial(s)}
                          />
                          <span className="font-mono">{s}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-sm font-medium text-slate-700">
                  {t('stock.serialsSelected', { count: selected.length })}
                </p>
                {errors.serials && (
                  <p role="alert" className="text-sm text-red-600">
                    {t(errors.serials)}
                  </p>
                )}
              </div>
            )}

            {isOpening && (
              <Input
                label={t('stock.unitCost')}
                inputMode="decimal"
                placeholder="0.00"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                error={errors.cost && t(errors.cost)}
              />
            )}

            <Textarea
              label={t('stock.note')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              error={errors.note && t(errors.note)}
            />
          </>
        )}

        {formError && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {t(formError)}
          </p>
        )}

        <div className="flex justify-end border-t border-slate-100 pt-4">
          <Button type="submit" loading={record.isPending} disabled={!product}>
            {record.isPending
              ? t('common.saving')
              : t(mode === 'in' ? 'stock.recordIn' : 'stock.recordOut')}
          </Button>
        </div>
      </form>
    </Card>
  )
}
