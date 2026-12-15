import { useQuery } from '@tanstack/react-query'
import type { Currency } from '@/lib/currency'
import { todayPhnomPenh } from '@/lib/dates'
import { db } from '@/lib/db'
import { one } from '@/lib/postgrest'

export interface DashboardData {
  todaySalesCount: number
  todaySalesUsd: number
  monthSalesCount: number
  monthSalesUsd: number
  unpaidSalesCount: number
  activeProductCount: number
  lowStockItems: {
    product_id: string
    sku: string
    name: string
    name_km: string | null
    unit: string
    quantity_on_hand: number
    low_stock_threshold: number
  }[]
  pendingExpensesCount: number
  todayIncomeUsd: number
  todayExpenseUsd: number
  unpaidPurchasesCount: number
  recentSales: {
    id: string
    sale_no: string
    sale_date: string
    currency: Currency
    total_amount: number
    payment_status: 'unpaid' | 'partial' | 'paid'
    customer: string | null
  }[]
}

export function useDashboard(isManagerUp: boolean) {
  return useQuery({
    queryKey: ['dashboard', isManagerUp],
    queryFn: async (): Promise<DashboardData> => {
      const today = todayPhnomPenh()
      const monthStart = `${today.slice(0, 7)}-01`

      const [
        todaySalesRes,
        monthSalesRes,
        unpaidSalesRes,
        invCountRes,
        lowStockRes,
        pendingExpRes,
        todayIncRes,
        todayExpRes,
        recentSalesRes,
        unpaidPurchasesRes,
      ] = await Promise.all([
        db
          .from('sales')
          .select('total_usd')
          .eq('status', 'completed')
          .eq('sale_date', today),
        db
          .from('sales')
          .select('total_usd')
          .eq('status', 'completed')
          .gte('sale_date', monthStart),
        db
          .from('sales')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'completed')
          .in('payment_status', ['unpaid', 'partial']),
        db
          .from('products')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true),
        db
          .from('v_inventory')
          .select('product_id, sku, name, name_km, unit, quantity_on_hand, low_stock_threshold')
          .eq('is_active', true)
          .eq('is_low_stock', true)
          .order('quantity_on_hand', { ascending: true })
          .limit(8),
        db
          .from('v_expense_entries')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'completed')
          .eq('approval_status', 'pending'),
        db
          .from('v_income_entries')
          .select('cash_in_usd')
          .eq('status', 'completed')
          .eq('entry_date', today),
        db
          .from('v_expense_entries')
          .select('cash_out_usd, cash_in_usd')
          .eq('status', 'completed')
          .eq('entry_date', today),
        db
          .from('sales')
          .select('id, sale_no, sale_date, currency, total_amount, payment_status, customers(name)')
          .eq('status', 'completed')
          .order('sale_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(5),
        isManagerUp
          ? db
              .from('purchases')
              .select('id', { count: 'exact', head: true })
              .eq('status', 'completed')
              .in('payment_status', ['unpaid', 'partial'])
          : Promise.resolve({ count: 0, error: null }),
      ])

      const firstErr = [
        todaySalesRes.error,
        monthSalesRes.error,
        unpaidSalesRes.error,
        invCountRes.error,
        lowStockRes.error,
        pendingExpRes.error,
        todayIncRes.error,
        todayExpRes.error,
        recentSalesRes.error,
        unpaidPurchasesRes.error,
      ].find(Boolean)
      if (firstErr) throw firstErr

      const todaySalesRows = (todaySalesRes.data ?? []) as { total_usd: number }[]
      const monthSalesRows = (monthSalesRes.data ?? []) as { total_usd: number }[]
      const todayIncRows = (todayIncRes.data ?? []) as { cash_in_usd: number }[]
      const todayExpRows = (todayExpRes.data ?? []) as { cash_out_usd: number; cash_in_usd: number }[]

      return {
        todaySalesCount: todaySalesRows.length,
        todaySalesUsd: todaySalesRows.reduce((s, r) => s + Number(r.total_usd), 0),
        monthSalesCount: monthSalesRows.length,
        monthSalesUsd: monthSalesRows.reduce((s, r) => s + Number(r.total_usd), 0),
        unpaidSalesCount: unpaidSalesRes.count ?? 0,
        activeProductCount: invCountRes.count ?? 0,
        lowStockItems: (lowStockRes.data ?? []) as DashboardData['lowStockItems'],
        pendingExpensesCount: pendingExpRes.count ?? 0,
        todayIncomeUsd: todayIncRows.reduce((s, r) => s + Number(r.cash_in_usd), 0),
        todayExpenseUsd: todayExpRows.reduce(
          (s, r) => s + Number(r.cash_out_usd) - Number(r.cash_in_usd),
          0,
        ),
        unpaidPurchasesCount: unpaidPurchasesRes.count ?? 0,
        recentSales: (recentSalesRes.data ?? []).map((r: Record<string, unknown>) => ({
          id: r.id as string,
          sale_no: r.sale_no as string,
          sale_date: r.sale_date as string,
          currency: r.currency as Currency,
          total_amount: Number(r.total_amount),
          payment_status: r.payment_status as 'unpaid' | 'partial' | 'paid',
          customer: one(r.customers as { name: string } | { name: string }[] | null)?.name ?? null,
        })),
      }
    },
  })
}
