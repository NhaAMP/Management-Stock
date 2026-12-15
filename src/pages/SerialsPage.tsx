import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import {
  SERIAL_PAGE_SIZE,
  SERIAL_STATUSES,
  useSerials,
  type SerialStatus,
} from '@/features/serials/api'
import { formatDateTime } from '@/lib/dates'
import { localName } from '@/lib/localized'
import { useDebounce } from '@/lib/useDebounce'

const TONE: Record<SerialStatus, 'green' | 'blue' | 'red' | 'amber'> = {
  in_stock: 'green',
  sold: 'blue',
  damaged: 'red',
  returned_to_supplier: 'amber',
}

export default function SerialsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'

  const [searchInput, setSearchInput] = useState('')
  const search = useDebounce(searchInput)
  const [status, setStatus] = useState<SerialStatus | ''>('')
  const [page, setPage] = useState(1)

  const serials = useSerials({ search, status, page })
  const rows = serials.data?.rows ?? []
  const total = serials.data?.total ?? 0

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t('serials.title')}</h1>
        <p className="text-sm text-slate-600">{t('serials.subtitle')}</p>
      </div>

      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label={t('common.search')}
            placeholder={t('serials.searchPlaceholder')}
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value)
              setPage(1)
            }}
          />
          <Select
            label={t('common.status')}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as SerialStatus | '')
              setPage(1)
            }}
          >
            <option value="">{t('serials.allStatuses')}</option>
            {SERIAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`serials.statuses.${s}`)}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {serials.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {serials.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void serials.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {serials.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('common.noResults')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-[#edeae2] overflow-hidden rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
            {rows.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <div className="break-all font-mono text-sm font-medium">{s.serial_number}</div>
                  <div className="truncate text-sm">
                    {s.product ? localName(s.product.name, s.product.name_km, lang) : '-'}
                  </div>
                  <div className="text-xs text-slate-500">
                    <span className="font-mono">{s.product?.sku}</span> · {t('serials.added')}{' '}
                    {formatDateTime(s.created_at, lang)}
                  </div>
                  {s.sold && (
                    <div className="text-xs text-slate-600">
                      {t('serials.invoice')}: <span className="font-mono">{s.sold.saleNo}</span> ·{' '}
                      {s.sold.customerName ?? t('serials.walkIn')}
                    </div>
                  )}
                </div>
                <Badge tone={TONE[s.status]}>{t(`serials.statuses.${s.status}`)}</Badge>
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={SERIAL_PAGE_SIZE} total={total} onChange={setPage} />
        </>
      )}
    </div>
  )
}
