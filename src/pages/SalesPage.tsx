import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { SaleDetailModal } from '@/features/sales/SaleDetailModal'
import {
  SALES_PAGE_SIZE,
  useSales,
  type PaymentStatus,
  type SaleType,
} from '@/features/sales/api'
import { formatMoney } from '@/lib/currency'
import { formatDate } from '@/lib/dates'

export default function SalesPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | ''>('')
  const [saleType, setSaleType] = useState<SaleType | ''>('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)

  const sales = useSales({ paymentStatus, saleType, page })
  const rows = sales.data?.rows ?? []

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('sales.title')}</h1>
          <p className="text-sm text-slate-600">{t('sales.subtitle')}</p>
        </div>
        <Link to="/pos">
          <Button>
            <Plus className="size-4" />
            {t('sales.newSale')}
          </Button>
        </Link>
      </div>

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label={t('purchases.paymentStatus')}
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value as PaymentStatus | '')
              setPage(1)
            }}
          >
            <option value="">{t('common.all')}</option>
            {(['unpaid', 'partial', 'paid'] as const).map((s) => (
              <option key={s} value={s}>
                {t(`purchases.pay.${s}`)}
              </option>
            ))}
          </Select>
          <Select
            label={t('pos.saleType')}
            value={saleType}
            onChange={(e) => {
              setSaleType(e.target.value as SaleType | '')
              setPage(1)
            }}
          >
            <option value="">{t('common.all')}</option>
            <option value="retail">{t('pos.types.retail')}</option>
            <option value="wholesale">{t('pos.types.wholesale')}</option>
          </Select>
        </div>
      </Card>

      {sales.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}
      {sales.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void sales.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}
      {sales.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('sales.empty')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-[#edeae2] overflow-hidden rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
            {rows.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(s.id)}
                  className="flex w-full items-start justify-between gap-3 p-3 text-left hover:bg-[#f5f4ef]/80"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-medium">{s.sale_no}</span>
                      <Badge tone="slate">{t(`pos.types.${s.sale_type}`)}</Badge>
                    </div>
                    <div className="truncate text-sm">{s.customer ?? t('pos.walkIn')}</div>
                    <div className="text-xs text-slate-500">{formatDate(s.sale_date, lang)}</div>
                  </div>
                  <div className="shrink-0 space-y-1 text-right">
                    <div className="text-sm font-semibold">
                      {formatMoney(s.total_amount, s.currency, lang)}
                    </div>
                    <Badge
                      tone={
                        s.status === 'void'
                          ? 'slate'
                          : s.payment_status === 'paid'
                            ? 'green'
                            : s.payment_status === 'partial'
                              ? 'amber'
                              : 'red'
                      }
                    >
                      {s.status === 'void' ? t('purchases.void') : t(`purchases.pay.${s.payment_status}`)}
                    </Badge>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={SALES_PAGE_SIZE}
            total={sales.data?.total ?? 0}
            onChange={setPage}
          />
        </>
      )}

      <SaleDetailModal saleId={openId} onClose={() => setOpenId(null)} />
    </div>
  )
}
