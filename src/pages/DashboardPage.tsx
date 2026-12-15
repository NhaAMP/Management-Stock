import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  Package,
  PackagePlus,
  Receipt,
  ShoppingCart,
  Wallet,
} from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/auth/useAuth'
import { useCurrentRate } from '@/features/currency/useCurrentRate'
import { useDashboard } from '@/features/dashboard/api'
import { formatMoney } from '@/lib/currency'
import { formatDate } from '@/lib/dates'
import { localName } from '@/lib/localized'

export default function DashboardPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isManagerUp = profile?.role === 'admin' || profile?.role === 'manager'

  const rateQuery = useCurrentRate()
  const dash = useDashboard(isManagerUp)

  const d = dash.data

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('dashboard.title')}</h1>
          <p className="text-sm text-slate-600">{t('dashboard.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          {rateQuery.data && (
            <span className="rounded-full border border-[#e6e2d8] bg-[#fcfbf8] px-3 py-1 font-medium text-[#374151]">
              1 USD = {rateQuery.data.toLocaleString()} KHR
            </span>
          )}
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2">
        <Link to="/pos">
          <Button>
            <ShoppingCart className="size-4" />
            {t('nav.pos')}
          </Button>
        </Link>
        <Link to="/cashbook">
          <Button variant="secondary">
            <Wallet className="size-4" />
            {t('nav.cashbook')}
          </Button>
        </Link>
        <Link to="/stock">
          <Button variant="secondary">
            <ArrowLeftRight className="size-4" />
            {t('nav.stock')}
          </Button>
        </Link>
        {isManagerUp && (
          <Link to="/purchases/new">
            <Button variant="secondary">
              <PackagePlus className="size-4" />
              {t('purchases.new')}
            </Button>
          </Link>
        )}
      </div>

      {dash.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {dash.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void dash.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {d && (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {t('dashboard.todaySales')}
                  </div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {formatMoney(d.todaySalesUsd, 'USD', lang)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {t('dashboard.invoicesCount', { count: d.todaySalesCount })}
                  </div>
                </div>
                <Receipt className="size-5 text-[#0f766e]" />
              </div>
            </Card>

            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {t('dashboard.monthSales')}
                  </div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {formatMoney(d.monthSalesUsd, 'USD', lang)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {t('dashboard.invoicesCount', { count: d.monthSalesCount })}
                  </div>
                </div>
                <ShoppingCart className="size-5 text-green-600" />
              </div>
            </Card>

            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {t('dashboard.lowStock')}
                  </div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {d.lowStockItems.length}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {t('dashboard.activeProducts', { count: d.activeProductCount })}
                  </div>
                </div>
                <AlertTriangle
                  className={`size-5 ${d.lowStockItems.length > 0 ? 'text-amber-600' : 'text-slate-400'}`}
                />
              </div>
            </Card>

            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {t('dashboard.pendingApprovals')}
                  </div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {d.pendingExpensesCount}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    <Link to="/cashbook" className="text-[#0f766e] hover:underline">
                      {t('dashboard.openCashbook')}
                    </Link>
                  </div>
                </div>
                <Clock
                  className={`size-5 ${d.pendingExpensesCount > 0 ? 'text-amber-600' : 'text-slate-400'}`}
                />
              </div>
            </Card>
          </div>

          {/* Secondary Row: Cashbook Today + Unpaid Balances */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card title={t('dashboard.todayCashbook')}>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">{t('dashboard.manualIncomeToday')}</span>
                  <span className="font-semibold text-green-700">
                    {formatMoney(d.todayIncomeUsd, 'USD', lang)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">{t('dashboard.expenseToday')}</span>
                  <span className="font-semibold text-red-700">
                    {formatMoney(d.todayExpenseUsd, 'USD', lang)}
                  </span>
                </div>
              </div>
            </Card>

            <Card title={t('dashboard.receivables')}>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-600">{t('dashboard.unpaidSales')}</span>
                <Link to="/sales" className="font-semibold text-[#0f766e] hover:underline">
                  {d.unpaidSalesCount}
                </Link>
              </div>
            </Card>

            {isManagerUp && (
              <Card title={t('dashboard.payables')}>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">{t('dashboard.unpaidPurchases')}</span>
                  <Link to="/purchases" className="font-semibold text-[#0f766e] hover:underline">
                    {d.unpaidPurchasesCount}
                  </Link>
                </div>
              </Card>
            )}
          </div>

          {/* Bottom Panels: Low Stock & Recent Sales */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title={t('dashboard.lowStockList')}>
              {d.lowStockItems.length === 0 ? (
                <div className="flex items-center gap-2 py-4 text-sm text-slate-500">
                  <Package className="size-4 text-green-600" />
                  {t('dashboard.allStockHealthy')}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {d.lowStockItems.map((item) => (
                    <li key={item.product_id} className="flex items-center justify-between py-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {localName(item.name, item.name_km, lang)}
                        </div>
                        <div className="font-mono text-xs text-slate-500">{item.sku}</div>
                      </div>
                      <Badge tone={item.quantity_on_hand <= 0 ? 'red' : 'amber'}>
                        {item.quantity_on_hand} {item.unit}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 text-right">
                <Link to="/stock" className="text-xs font-medium text-[#0f766e] hover:underline">
                  {t('dashboard.manageStock')} →
                </Link>
              </div>
            </Card>

            <Card title={t('dashboard.recentSales')}>
              {d.recentSales.length === 0 ? (
                <p className="py-4 text-sm text-slate-500">{t('sales.empty')}</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {d.recentSales.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-slate-800">
                          {s.sale_no}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {s.customer ?? t('pos.walkIn')} · {formatDate(s.sale_date, lang)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-semibold">
                          {formatMoney(s.total_amount, s.currency, lang)}
                        </div>
                        <Badge
                          tone={
                            s.payment_status === 'paid'
                              ? 'green'
                              : s.payment_status === 'partial'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {t(`purchases.pay.${s.payment_status}`)}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 text-right">
                <Link to="/sales" className="text-xs font-medium text-[#0f766e] hover:underline">
                  {t('dashboard.viewAllSales')} →
                </Link>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
