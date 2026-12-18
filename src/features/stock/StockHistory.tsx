import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { ProductPicker, type PickerProduct } from '@/components/ProductPicker'
import { formatDateTime } from '@/lib/dates'
import { localName } from '@/lib/localized'
import { cn } from '@/lib/cn'
import {
  HISTORY_PAGE_SIZE,
  MOVEMENT_TYPES,
  useStaffNames,
  useStockMovements,
  type MovementType,
} from './api'

export function StockHistory() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'

  const [product, setProduct] = useState<PickerProduct | null>(null)
  const [type, setType] = useState<MovementType | ''>('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)

  const movements = useStockMovements({ productId: product?.id ?? '', type, from, to, page })
  const names = useStaffNames()

  const rows = movements.data?.rows ?? []
  const total = movements.data?.total ?? 0

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <ProductPicker
              label={t('stock.history.product')}
              value={product}
              onChange={(p) => {
                setProduct(p)
                setPage(1)
              }}
            />
          </div>
          <Select
            label={t('stock.history.type')}
            value={type}
            onChange={(e) => {
              setType(e.target.value as MovementType | '')
              setPage(1)
            }}
          >
            <option value="">{t('stock.history.allTypes')}</option>
            {MOVEMENT_TYPES.map((m) => (
              <option key={m} value={m}>
                {t(`stock.types.${m}`)}
              </option>
            ))}
          </Select>
          <Input
            label={t('stock.history.from')}
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => {
              setFrom(e.target.value)
              setPage(1)
            }}
          />
          <Input
            label={t('stock.history.to')}
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => {
              setTo(e.target.value)
              setPage(1)
            }}
          />
        </div>
      </Card>

      {movements.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {movements.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void movements.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {movements.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('stock.history.empty')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {rows.map((m) => {
              const incoming = m.quantity_change > 0
              const by = m.created_by ? names.data?.[m.created_by] : undefined
              const approvedBy = m.approved_by ? names.data?.[m.approved_by] : undefined
              return (
                <li key={m.id} className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0 space-y-1">
                    <div className="truncate text-sm font-medium">
                      {m.products ? localName(m.products.name, m.products.name_km, lang) : '-'}
                    </div>
                    <div className="font-mono text-xs text-slate-500">{m.products?.sku}</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <Badge tone={incoming ? 'green' : 'red'}>
                        {t(`stock.types.${m.movement_type}`)}
                      </Badge>
                      {m.reason && <span>{t(`stock.reasons.${m.reason}`)}</span>}
                      <span>{formatDateTime(m.created_at, lang)}</span>
                      {by && <span>· {by}</span>}
                      {approvedBy && (
                        <span>· {t('stock.approvals.approvedBy', { name: approvedBy })}</span>
                      )}
                    </div>
                    {m.note && <p className="text-xs text-slate-600">{m.note}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={cn(
                        'text-base font-semibold',
                        incoming ? 'text-green-700' : 'text-red-700',
                      )}
                    >
                      {incoming ? '+' : ''}
                      {m.quantity_change} {m.products?.unit}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t('stock.history.balance')}: {m.balance_after ?? '-'}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          <Pagination page={page} pageSize={HISTORY_PAGE_SIZE} total={total} onChange={setPage} />
        </>
      )}
    </div>
  )
}
