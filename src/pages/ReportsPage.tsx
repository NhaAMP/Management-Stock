import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { useExpenseCodes, useIncomeCodes } from '@/features/codes/api'
import {
  mondayToSaturday,
  monthBounds,
  useReportData,
  type ReportBundle,
} from '@/features/reports/api'
import { downloadExcelCsv } from '@/features/reports/exportCsv'
import { cn } from '@/lib/cn'
import { formatMoney } from '@/lib/currency'
import { todayPhnomPenh } from '@/lib/dates'
import { localName } from '@/lib/localized'

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly'

function summarizeProfit(data: ReportBundle) {
  const salesUsd = data.sales.reduce((s, r) => s + r.total_usd, 0)
  const cogsUsd = data.cogs.reduce((s, r) => s + r.cost_usd, 0)
  const operatingExpUsd = data.expense
    .filter((e) => e.code_kind === 'expense')
    .reduce((s, e) => s + (e.cash_out_usd - e.cash_in_usd), 0)
  const netProfitUsd = salesUsd - cogsUsd - operatingExpUsd

  const newCust = data.sales.filter((s) => s.customer_id && s.customer_was_new === true).length
  const retCust = data.sales.filter((s) => s.customer_id && s.customer_was_new === false).length
  const walkIn = data.sales.filter((s) => !s.customer_id).length

  return { salesUsd, cogsUsd, operatingExpUsd, netProfitUsd, newCust, retCust, walkIn }
}

export default function ReportsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const today = todayPhnomPenh()

  const [period, setPeriod] = useState<Period>('daily')
  const [dateStr, setDateStr] = useState(today)
  const [monthStr, setMonthStr] = useState(today.slice(0, 7))
  const [yearStr, setYearStr] = useState(today.slice(0, 4))

  const weekDays = useMemo(() => mondayToSaturday(dateStr), [dateStr])
  const { startDate, endDate } = useMemo(() => {
    if (period === 'daily') return { startDate: dateStr, endDate: dateStr }
    if (period === 'weekly') return { startDate: weekDays[0], endDate: weekDays[5] }
    if (period === 'monthly') {
      const b = monthBounds(monthStr)
      return { startDate: b.start, endDate: b.end }
    }
    return { startDate: `${yearStr}-01-01`, endDate: `${yearStr}-12-31` }
  }, [period, dateStr, weekDays, monthStr, yearStr])

  const incCodes = useIncomeCodes()
  const expCodes = useExpenseCodes()
  const report = useReportData(startDate, endDate)

  const columns: { key: string; label: string }[] = useMemo(() => {
    if (period === 'daily') {
      return [
        { key: 'USD', label: 'USD' },
        { key: 'KHR', label: 'KHR' },
        { key: 'USD_EQ', label: t('reports.usdEq') },
      ]
    }
    if (period === 'weekly') {
      return weekDays.map((d) => ({
        key: d,
        label: new Intl.DateTimeFormat(lang === 'km' ? 'km-KH' : 'en-GB', {
          weekday: 'short',
          day: '2-digit',
          timeZone: 'UTC',
        }).format(new Date(`${d}T00:00:00Z`)),
      }))
    }
    if (period === 'monthly') {
      return [
        { key: 'USD', label: 'USD' },
        { key: 'KHR', label: 'KHR' },
        { key: 'USD_EQ', label: t('reports.usdEq') },
      ]
    }
    return Array.from({ length: 12 }, (_, idx) => {
      const m = String(idx + 1).padStart(2, '0')
      return {
        key: `${yearStr}-${m}`,
        label: new Intl.DateTimeFormat(lang === 'km' ? 'km-KH' : 'en-US', {
          month: 'short',
          timeZone: 'UTC',
        }).format(new Date(`${yearStr}-${m}-01T00:00:00Z`)),
      }
    })
  }, [period, weekDays, yearStr, lang, t])

  const data = report.data
  const summary = data ? summarizeProfit(data) : null

  const incomeRows = useMemo(() => {
    if (!data || !incCodes.data) return []
    return incCodes.data.map((c) => {
      const matching = data.income.filter((r) => r.income_code === c.code)
      const vals: Record<string, number> = {}
      if (period === 'daily' || period === 'monthly') {
        vals.USD = matching.filter((r) => r.currency === 'USD').reduce((s, r) => s + r.cash_in, 0)
        vals.KHR = matching.filter((r) => r.currency === 'KHR').reduce((s, r) => s + r.cash_in, 0)
        vals.USD_EQ = matching.reduce((s, r) => s + r.cash_in_usd, 0)
      } else if (period === 'weekly') {
        for (const col of columns) {
          vals[col.key] = matching
            .filter((r) => r.entry_date === col.key)
            .reduce((s, r) => s + r.cash_in_usd, 0)
        }
      } else {
        for (const col of columns) {
          vals[col.key] = matching
            .filter((r) => r.entry_date.startsWith(col.key))
            .reduce((s, r) => s + r.cash_in_usd, 0)
        }
      }
      const totalEq = matching.reduce((s, r) => s + r.cash_in_usd, 0)
      return { code: c.code, name: localName(c.name, c.name_km, lang), vals, totalEq }
    })
  }, [data, incCodes.data, period, columns, lang])

  const expenseRows = useMemo(() => {
    if (!data || !expCodes.data) return []
    return expCodes.data.codes.map((c) => {
      const matching = data.expense.filter((r) => r.expense_code === c.code)
      const vals: Record<string, number> = {}
      if (period === 'daily' || period === 'monthly') {
        vals.USD = matching
          .filter((r) => r.currency === 'USD')
          .reduce((s, r) => s + (r.cash_out - r.cash_in), 0)
        vals.KHR = matching
          .filter((r) => r.currency === 'KHR')
          .reduce((s, r) => s + (r.cash_out - r.cash_in), 0)
        vals.USD_EQ = matching.reduce((s, r) => s + (r.cash_out_usd - r.cash_in_usd), 0)
      } else if (period === 'weekly') {
        for (const col of columns) {
          vals[col.key] = matching
            .filter((r) => r.entry_date === col.key)
            .reduce((s, r) => s + (r.cash_out_usd - r.cash_in_usd), 0)
        }
      } else {
        for (const col of columns) {
          vals[col.key] = matching
            .filter((r) => r.entry_date.startsWith(col.key))
            .reduce((s, r) => s + (r.cash_out_usd - r.cash_in_usd), 0)
        }
      }
      const totalEq = matching.reduce((s, r) => s + (r.cash_out_usd - r.cash_in_usd), 0)
      return {
        code: c.code,
        group: c.group_code,
        name: localName(c.name, c.name_km, lang),
        vals,
        totalEq,
      }
    })
  }, [data, expCodes.data, period, columns, lang])

  const handleExportExcel = () => {
    if (!data) return
    const isMatrix = period === 'weekly' || period === 'yearly'
    const headers = [
      t('reports.section'),
      t('cashbook.cols.code'),
      t('reports.description'),
      ...columns.map((c) => c.label),
      ...(isMatrix ? [t('purchases.total')] : []),
    ]
    const csvRows: (string | number)[][] = [
      ...incomeRows.map((r) => [
        t('codes.tabs.income'),
        r.code,
        r.name,
        ...columns.map((c) => Number((r.vals[c.key] ?? 0).toFixed(2))),
        ...(isMatrix ? [Number(r.totalEq.toFixed(2))] : []),
      ]),
      ...expenseRows.map((r) => [
        t('codes.tabs.expense'),
        r.code,
        r.name,
        ...columns.map((c) => Number((r.vals[c.key] ?? 0).toFixed(2))),
        ...(isMatrix ? [Number(r.totalEq.toFixed(2))] : []),
      ]),
    ]
    downloadExcelCsv(`report-${period}-${startDate}.csv`, headers, csvRows)
  }

  const isMatrix = period === 'weekly' || period === 'yearly'

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold">{t('reports.title')}</h1>
          <p className="text-sm text-slate-600">{t('reports.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={!data} onClick={handleExportExcel}>
            <Download className="size-4" />
            {t('reports.exportExcel')}
          </Button>
          <Button variant="secondary" size="sm" disabled={!data} onClick={() => window.print()}>
            <Printer className="size-4" />
            {t('reports.exportPdf')}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div role="tablist" className="inline-flex rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] p-0.5">
          {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={period === p}
              onClick={() => setPeriod(p)}
              className={cn(
                'rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors',
                period === p ? 'bg-[#0f766e] text-white' : 'text-[#374151] hover:bg-[#f0eee6]',
              )}
            >
              {t(`reports.tabs.${p}`)}
            </button>
          ))}
        </div>

        <div className="w-48">
          {(period === 'daily' || period === 'weekly') && (
            <Input
              type="date"
              label={period === 'weekly' ? t('reports.weekOf') : t('cashbook.cols.date')}
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
            />
          )}
          {period === 'monthly' && (
            <Input
              type="month"
              label={t('reports.month')}
              value={monthStr}
              onChange={(e) => setMonthStr(e.target.value)}
            />
          )}
          {period === 'yearly' && (
            <Input
              type="number"
              min={2020}
              max={2100}
              label={t('reports.year')}
              value={yearStr}
              onChange={(e) => setYearStr(e.target.value)}
            />
          )}
        </div>
      </div>

      <div className="hidden print:block">
        <h2 className="text-lg font-bold">
          {t('reports.title')} — {t(`reports.tabs.${period}`)} ({startDate} → {endDate})
        </h2>
      </div>

      {report.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {report.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void report.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {summary && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Card>
              <div className="text-xs text-slate-500">{t('reports.salesRevenue')}</div>
              <div className="mt-1 text-lg font-bold text-slate-900">
                {formatMoney(summary.salesUsd, 'USD', lang)}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-slate-500">{t('reports.cogs')}</div>
              <div className="mt-1 text-lg font-bold text-slate-700">
                {formatMoney(summary.cogsUsd, 'USD', lang)}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-slate-500">{t('reports.operatingExpense')}</div>
              <div className="mt-1 text-lg font-bold text-red-700">
                {formatMoney(summary.operatingExpUsd, 'USD', lang)}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-slate-500">{t('reports.netProfit')}</div>
              <div
                className={cn(
                  'mt-1 text-lg font-bold',
                  summary.netProfitUsd >= 0 ? 'text-green-700' : 'text-red-700',
                )}
              >
                {formatMoney(summary.netProfitUsd, 'USD', lang)}
              </div>
            </Card>
            <Card>
              <div className="text-xs text-slate-500">{t('reports.customersTitle')}</div>
              <div className="mt-1 text-xs font-medium text-slate-700">
                {t('reports.customerBreakdown', {
                  newCount: summary.newCust,
                  retCount: summary.retCust,
                  walkIn: summary.walkIn,
                })}
              </div>
            </Card>
          </div>

          <Card title={`${t('codes.tabs.income')} (${startDate} → ${endDate})`}>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#e6e2d8] text-xs sm:text-sm print:divide-slate-300">
                <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase text-[#4b5563] print:bg-white print:text-black">
                  <tr>
                    <th className="px-2.5 py-2">{t('cashbook.cols.code')}</th>
                    <th className="px-2.5 py-2">{t('reports.description')}</th>
                    {columns.map((c) => (
                      <th key={c.key} className="whitespace-nowrap px-2.5 py-2 text-right">
                        {c.label}
                      </th>
                    ))}
                    {isMatrix && (
                      <th className="px-2.5 py-2 text-right">{t('purchases.total')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {incomeRows.map((r) => (
                    <tr key={r.code}>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0f766e] print:text-black">
                        {r.code}
                      </td>
                      <td className="px-2.5 py-1.5">{r.name}</td>
                      {columns.map((c) => (
                        <td key={c.key} className="whitespace-nowrap px-2.5 py-1.5 text-right">
                          {c.key === 'KHR'
                            ? formatMoney(r.vals[c.key] ?? 0, 'KHR', lang)
                            : formatMoney(r.vals[c.key] ?? 0, 'USD', lang)}
                        </td>
                      ))}
                      {isMatrix && (
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold">
                          {formatMoney(r.totalEq, 'USD', lang)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title={`${t('codes.tabs.expense')} (${startDate} → ${endDate})`}>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#e6e2d8] text-xs sm:text-sm print:divide-slate-300">
                <thead className="bg-[#efede6] text-left text-xs font-semibold uppercase text-[#4b5563] print:bg-white print:text-black">
                  <tr>
                    <th className="px-2.5 py-2">{t('cashbook.cols.code')}</th>
                    <th className="px-2.5 py-2">{t('reports.description')}</th>
                    {columns.map((c) => (
                      <th key={c.key} className="whitespace-nowrap px-2.5 py-2 text-right">
                        {c.label}
                      </th>
                    ))}
                    {isMatrix && (
                      <th className="px-2.5 py-2 text-right">{t('purchases.total')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenseRows.map((r) => (
                    <tr key={r.code}>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0f766e] print:text-black">
                        {r.code}
                      </td>
                      <td className="px-2.5 py-1.5">{r.name}</td>
                      {columns.map((c) => (
                        <td key={c.key} className="whitespace-nowrap px-2.5 py-1.5 text-right">
                          {c.key === 'KHR'
                            ? formatMoney(r.vals[c.key] ?? 0, 'KHR', lang)
                            : formatMoney(r.vals[c.key] ?? 0, 'USD', lang)}
                        </td>
                      ))}
                      {isMatrix && (
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-semibold">
                          {formatMoney(r.totalEq, 'USD', lang)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
