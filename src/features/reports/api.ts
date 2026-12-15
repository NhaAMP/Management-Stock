import { useQuery } from '@tanstack/react-query'
import type { Currency } from '@/lib/currency'
import { db } from '@/lib/db'
import { one } from '@/lib/postgrest'

export interface ReportIncomeRow {
  entry_date: string
  income_code: string
  cash_in: number
  currency: Currency
  cash_in_usd: number
}

export interface ReportExpenseRow {
  entry_date: string
  expense_code: string
  code_kind: 'expense' | 'receivable' | 'non_cash' | 'debt_payment'
  cash_in: number
  cash_out: number
  currency: Currency
  cash_in_usd: number
  cash_out_usd: number
}

export interface ReportSaleRow {
  id: string
  sale_date: string
  total_usd: number
  customer_id: string | null
  customer_was_new: boolean | null
}

export interface ReportCogsRow {
  sale_date: string
  cost_usd: number
}

export interface ReportBundle {
  income: ReportIncomeRow[]
  expense: ReportExpenseRow[]
  sales: ReportSaleRow[]
  cogs: ReportCogsRow[]
}

/** Given any YYYY-MM-DD, returns Monday..Saturday (6 days) of that week. */
export function mondayToSaturday(anchorDate: string): string[] {
  const [y, m, d] = anchorDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() // 0=Sun, 1=Mon..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day
  dt.setUTCDate(dt.getUTCDate() + diffToMon)
  const days: string[] = []
  for (let i = 0; i < 6; i++) {
    const cur = new Date(dt)
    cur.setUTCDate(dt.getUTCDate() + i)
    days.push(cur.toISOString().slice(0, 10))
  }
  return days
}

export function monthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function useReportData(startDate: string, endDate: string) {
  return useQuery({
    queryKey: ['reports', startDate, endDate],
    enabled: !!startDate && !!endDate,
    queryFn: async (): Promise<ReportBundle> => {
      const [incRes, expRes, salesRes, cogsRes] = await Promise.all([
        db
          .from('v_income_entries')
          .select('entry_date, income_code, cash_in, currency, cash_in_usd')
          .eq('status', 'completed')
          .gte('entry_date', startDate)
          .lte('entry_date', endDate),
        db
          .from('v_expense_entries')
          .select(
            'entry_date, expense_code, code_kind, cash_in, cash_out, currency, cash_in_usd, cash_out_usd',
          )
          .eq('status', 'completed')
          .gte('entry_date', startDate)
          .lte('entry_date', endDate),
        db
          .from('sales')
          .select('id, sale_date, total_usd, customer_id, customer_was_new')
          .eq('status', 'completed')
          .gte('sale_date', startDate)
          .lte('sale_date', endDate),
        db
          .from('sale_items')
          .select('quantity, sale_item_costs(unit_cost_usd), sales!inner(sale_date, status)')
          .eq('sales.status', 'completed')
          .gte('sales.sale_date', startDate)
          .lte('sales.sale_date', endDate),
      ])

      if (incRes.error) throw incRes.error
      if (expRes.error) throw expRes.error
      if (salesRes.error) throw salesRes.error
      if (cogsRes.error) throw cogsRes.error

      const income: ReportIncomeRow[] = (incRes.data ?? []).map((r: Record<string, unknown>) => ({
        entry_date: r.entry_date as string,
        income_code: r.income_code as string,
        cash_in: Number(r.cash_in),
        currency: r.currency as Currency,
        cash_in_usd: Number(r.cash_in_usd),
      }))

      const expense: ReportExpenseRow[] = (expRes.data ?? []).map((r: Record<string, unknown>) => ({
        entry_date: r.entry_date as string,
        expense_code: r.expense_code as string,
        code_kind: r.code_kind as ReportExpenseRow['code_kind'],
        cash_in: Number(r.cash_in),
        cash_out: Number(r.cash_out),
        currency: r.currency as Currency,
        cash_in_usd: Number(r.cash_in_usd),
        cash_out_usd: Number(r.cash_out_usd),
      }))

      const sales: ReportSaleRow[] = (salesRes.data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        sale_date: r.sale_date as string,
        total_usd: Number(r.total_usd),
        customer_id: (r.customer_id as string | null) ?? null,
        customer_was_new: (r.customer_was_new as boolean | null) ?? null,
      }))

      const cogs: ReportCogsRow[] = (cogsRes.data ?? []).map((r: Record<string, unknown>) => {
        const qty = Number(r.quantity)
        const costObj = one(
          r.sale_item_costs as { unit_cost_usd: number } | { unit_cost_usd: number }[] | null,
        )
        const saleObj = one(
          r.sales as { sale_date: string } | { sale_date: string }[] | null,
        )
        return {
          sale_date: saleObj?.sale_date ?? startDate,
          cost_usd: qty * Number(costObj?.unit_cost_usd ?? 0),
        }
      })

      return { income, expense, sales, cogs }
    },
  })
}
