import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Download, Search } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/auth/useAuth'
import { useInventory } from '@/features/inventory/api'
import { downloadExcelCsv } from '@/features/reports/exportCsv'
import { cn } from '@/lib/cn'
import { formatMoney } from '@/lib/currency'
import { formatDateTime, todayPhnomPenh } from '@/lib/dates'
import { localName } from '@/lib/localized'

type StockFilter = 'all' | 'low' | 'out' | 'serial'

export default function InventoryPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isManagerUp = profile?.role === 'admin' || profile?.role === 'manager'
  const isStaffUp = isManagerUp || profile?.role === 'staff'

  const [filter, setFilter] = useState<StockFilter>('all')
  const [search, setSearch] = useState('')

  const inv = useInventory(isManagerUp)
  const items = useMemo(() => inv.data ?? [], [inv.data])

  const stats = useMemo(() => {
    const totalCount = items.length
    const outCount = items.filter((i) => i.quantity_on_hand <= 0).length
    const lowCount = items.filter((i) => i.is_low_stock && i.quantity_on_hand > 0).length
    const totalValueUsd = isManagerUp
      ? items.reduce((s, i) => s + (i.stock_value_usd ?? 0), 0)
      : null
    return { totalCount, lowCount, outCount, totalValueUsd }
  }, [items, isManagerUp])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((i) => {
      if (filter === 'low' && !i.is_low_stock) return false
      if (filter === 'out' && i.quantity_on_hand > 0) return false
      if (filter === 'serial' && !i.track_serial) return false
      if (q) {
        const match =
          i.name.toLowerCase().includes(q) ||
          (i.name_km ?? '').toLowerCase().includes(q) ||
          i.sku.toLowerCase().includes(q) ||
          (i.barcode ?? '').toLowerCase().includes(q)
        if (!match) return false
      }
      return true
    })
  }, [items, filter, search])

  const handleExport = () => {
    const headers = [
      t('products.sku'),
      t('products.barcode'),
      t('products.name'),
      t('inventory.onHand'),
      t('products.unit'),
      t('inventory.lowLevel'),
      t('common.status'),
      ...(isManagerUp ? [t('inventory.avgCostUsd'), t('inventory.stockValueUsd')] : []),
      t('inventory.lastMovement'),
    ]
    const rows = filtered.map((i) => {
      const statusText =
        i.quantity_on_hand <= 0
          ? t('inventory.outOfStock')
          : i.is_low_stock
            ? t('inventory.lowStock')
            : t('inventory.healthy')
      return [
        i.sku,
        i.barcode ?? '',
        localName(i.name, i.name_km, lang),
        i.quantity_on_hand,
        i.unit,
        i.low_stock_threshold,
        statusText,
        ...(isManagerUp
          ? [
              Number((i.avg_cost_usd ?? 0).toFixed(2)),
              Number((i.stock_value_usd ?? 0).toFixed(2)),
            ]
          : []),
        i.last_movement_at ? formatDateTime(i.last_movement_at, lang) : '',
      ]
    })
    downloadExcelCsv(`inventory-${todayPhnomPenh()}.csv`, headers, rows)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('inventory.title')}</h1>
          <p className="text-sm text-slate-600">{t('inventory.subtitle')}</p>
        </div>
        <Button variant="secondary" size="sm" disabled={filtered.length === 0} onClick={handleExport}>
          <Download className="size-4" />
          {t('reports.exportExcel')}
        </Button>
      </div>

      {inv.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {inv.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void inv.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {inv.data && (
        <>
          {/* Summary cards */}
          <div
            className={cn(
              'grid grid-cols-1 gap-3 sm:grid-cols-3',
              isManagerUp && 'lg:grid-cols-4',
            )}
          >
            <Card>
              <div className="text-xs font-medium text-slate-500">{t('inventory.totalProducts')}</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{stats.totalCount}</div>
            </Card>
            <Card>
              <div className="text-xs font-medium text-slate-500">{t('inventory.lowStock')}</div>
              <div className="mt-1 text-2xl font-bold text-amber-700">{stats.lowCount}</div>
            </Card>
            <Card>
              <div className="text-xs font-medium text-slate-500">{t('inventory.outOfStock')}</div>
              <div className="mt-1 text-2xl font-bold text-red-700">{stats.outCount}</div>
            </Card>
            {isManagerUp && stats.totalValueUsd !== null && (
              <Card>
                <div className="text-xs font-medium text-slate-500">
                  {t('inventory.totalValue')}
                </div>
                <div className="mt-1 text-2xl font-bold text-[#0f766e]">
                  {formatMoney(stats.totalValueUsd, 'USD', lang)}
                </div>
              </Card>
            )}
          </div>

          {/* Filters & search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" className="inline-flex rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] p-0.5">
              {(['all', 'low', 'out', 'serial'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    filter === f ? 'bg-[#0f766e] text-white' : 'text-[#374151] hover:bg-[#f0eee6]',
                  )}
                >
                  {t(`inventory.filters.${f}`)}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('inventory.searchPlaceholder')}
                className="w-full rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] py-2 pl-9 pr-3 text-sm focus:border-[#0f766e] focus:outline-none"
              />
            </div>
          </div>

          {/* Inventory table */}
          {filtered.length === 0 ? (
            <Card>
              <p className="py-6 text-center text-sm text-slate-500">{t('common.noResults')}</p>
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
              <table className="min-w-full divide-y divide-[#e6e2d8] text-sm">
                <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase tracking-wide text-[#4b5563]">
                  <tr>
                    <th className="px-3 py-2.5">{t('stock.product')}</th>
                    <th className="px-3 py-2.5 text-right">{t('inventory.onHand')}</th>
                    <th className="px-3 py-2.5 text-right">{t('inventory.lowLevel')}</th>
                    <th className="px-3 py-2.5">{t('common.status')}</th>
                    {isManagerUp && (
                      <th className="px-3 py-2.5 text-right">{t('inventory.stockValue')}</th>
                    )}
                    <th className="px-3 py-2.5">{t('inventory.lastMovement')}</th>
                    {isStaffUp && (
                      <th className="px-3 py-2.5 text-right">{t('cashbook.cols.actions')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((i) => {
                    const isOut = i.quantity_on_hand <= 0
                    return (
                      <tr key={i.product_id}>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">
                              {localName(i.name, i.name_km, lang)}
                            </span>
                            {i.track_serial && (
                              <Badge tone="blue">{t('inventory.serialBadge')}</Badge>
                            )}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {i.sku}
                            {i.barcode ? ` · ${i.barcode}` : ''}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                          {i.quantity_on_hand} {i.unit}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-slate-500">
                          {i.low_stock_threshold} {i.unit}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <Badge tone={isOut ? 'red' : i.is_low_stock ? 'amber' : 'green'}>
                            {isOut
                              ? t('inventory.outOfStock')
                              : i.is_low_stock
                                ? t('inventory.lowStock')
                                : t('inventory.healthy')}
                          </Badge>
                        </td>
                        {isManagerUp && (
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                            {formatMoney(i.stock_value_usd ?? 0, 'USD', lang)}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">
                          {i.last_movement_at ? formatDateTime(i.last_movement_at, lang) : '—'}
                        </td>
                        {isStaffUp && (
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <Link
                              to="/stock"
                              className="text-xs font-medium text-[#0f766e] hover:underline"
                            >
                              {t('inventory.historyLink')}
                            </Link>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
