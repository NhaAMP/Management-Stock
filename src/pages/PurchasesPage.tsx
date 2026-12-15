import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { PurchaseDetailModal } from '@/features/purchases/PurchaseDetailModal'
import {
  PURCHASE_PAGE_SIZE,
  usePurchases,
  type PaymentStatus,
} from '@/features/purchases/api'
import { formatMoney } from '@/lib/currency'
import { formatDate } from '@/lib/dates'

export default function PurchasesPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const location = useLocation()
  const created = (location.state as { created?: string } | null)?.created

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | ''>('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)

  const purchases = usePurchases({ paymentStatus, page })
  const rows = purchases.data?.rows ?? []

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('purchases.title')}</h1>
          <p className="text-sm text-slate-600">{t('purchases.subtitle')}</p>
        </div>
        <Link to="/purchases/new">
          <Button>
            <Plus className="size-4" />
            {t('purchases.new')}
          </Button>
        </Link>
      </div>

      {created && (
        <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
          {t('purchases.created', { no: created })}
        </p>
      )}

      <Card>
        <div className="max-w-xs">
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
        </div>
      </Card>

      {purchases.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}
      {purchases.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void purchases.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}
      {purchases.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('purchases.empty')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-[#edeae2] overflow-hidden rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm">
            {rows.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(p.id)}
                  className="flex w-full items-start justify-between gap-3 p-3 text-left hover:bg-[#f5f4ef]/80"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-mono text-sm font-medium">{p.purchase_no}</div>
                    <div className="truncate text-sm">{p.supplier ?? t('purchases.noSupplier')}</div>
                    <div className="text-xs text-slate-500">{formatDate(p.purchase_date, lang)}</div>
                  </div>
                  <div className="shrink-0 space-y-1 text-right">
                    <div className="text-sm font-semibold">
                      {formatMoney(p.total_amount, p.currency, lang)}
                    </div>
                    <Badge
                      tone={
                        p.status === 'void'
                          ? 'slate'
                          : p.payment_status === 'paid'
                            ? 'green'
                            : p.payment_status === 'partial'
                              ? 'amber'
                              : 'red'
                      }
                    >
                      {p.status === 'void' ? t('purchases.void') : t(`purchases.pay.${p.payment_status}`)}
                    </Badge>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={PURCHASE_PAGE_SIZE}
            total={purchases.data?.total ?? 0}
            onChange={setPage}
          />
        </>
      )}

      <PurchaseDetailModal purchaseId={openId} onClose={() => setOpenId(null)} />
    </div>
  )
}
