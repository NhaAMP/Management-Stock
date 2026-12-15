import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { one } from '@/lib/postgrest'
import type { Currency } from '@/lib/currency'

export const PURCHASE_PAGE_SIZE = 20

export type PaymentStatus = 'unpaid' | 'partial' | 'paid'

export interface PurchaseRow {
  id: string
  purchase_no: string
  purchase_date: string
  currency: Currency
  total_amount: number
  paid_amount: number
  payment_status: PaymentStatus
  status: 'completed' | 'void'
  supplier: string | null
}

export interface PurchaseFilters {
  paymentStatus: PaymentStatus | ''
  page: number
}

export function usePurchases(f: PurchaseFilters) {
  return useQuery({
    queryKey: ['purchases', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db
        .from('purchases')
        .select(
          'id, purchase_no, purchase_date, currency, total_amount, paid_amount, payment_status, status, suppliers(name)',
          { count: 'exact' },
        )
      if (f.paymentStatus) q = q.eq('payment_status', f.paymentStatus)
      const offset = (f.page - 1) * PURCHASE_PAGE_SIZE
      const { data, error, count } = await q
        .order('purchase_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + PURCHASE_PAGE_SIZE - 1)
      if (error) throw error

      const rows: PurchaseRow[] = (data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        purchase_no: r.purchase_no as string,
        purchase_date: r.purchase_date as string,
        currency: r.currency as Currency,
        total_amount: Number(r.total_amount),
        paid_amount: Number(r.paid_amount),
        payment_status: r.payment_status as PaymentStatus,
        status: r.status as 'completed' | 'void',
        supplier: one(r.suppliers as { name: string } | { name: string }[] | null)?.name ?? null,
      }))
      return { rows, total: count ?? 0 }
    },
  })
}

type ProductEmbed = { sku: string; name: string; name_km: string | null; unit: string }

export interface PurchaseDetail {
  id: string
  purchase_no: string
  purchase_date: string
  currency: Currency
  exchange_rate: number
  subtotal: number
  discount_amount: number
  total_amount: number
  paid_amount: number
  payment_status: PaymentStatus
  status: 'completed' | 'void'
  note: string | null
  supplier: string | null
  items: { id: string; quantity: number; unit_cost: number; line_total: number; product: ProductEmbed | null }[]
  payments: { id: string; paid_at: string; method: string; amount: number; currency: Currency }[]
}

export function usePurchaseDetail(id: string | null) {
  return useQuery({
    queryKey: ['purchase', id],
    enabled: !!id,
    queryFn: async (): Promise<PurchaseDetail> => {
      const { data, error } = await db
        .from('purchases')
        .select(
          `id, purchase_no, purchase_date, currency, exchange_rate, subtotal, discount_amount,
           total_amount, paid_amount, payment_status, status, note, suppliers(name),
           purchase_items(id, quantity, unit_cost, line_total, products(sku, name, name_km, unit)),
           payments(id, paid_at, method, amount, currency)`,
        )
        .eq('id', id!)
        .single()
      if (error) throw error
      const r = data as Record<string, unknown>
      const items = (r.purchase_items as Record<string, unknown>[]) ?? []
      const payments = (r.payments as Record<string, unknown>[]) ?? []
      return {
        id: r.id as string,
        purchase_no: r.purchase_no as string,
        purchase_date: r.purchase_date as string,
        currency: r.currency as Currency,
        exchange_rate: Number(r.exchange_rate),
        subtotal: Number(r.subtotal),
        discount_amount: Number(r.discount_amount),
        total_amount: Number(r.total_amount),
        paid_amount: Number(r.paid_amount),
        payment_status: r.payment_status as PaymentStatus,
        status: r.status as 'completed' | 'void',
        note: (r.note as string | null) ?? null,
        supplier: one(r.suppliers as { name: string } | { name: string }[] | null)?.name ?? null,
        items: items.map((i) => ({
          id: i.id as string,
          quantity: Number(i.quantity),
          unit_cost: Number(i.unit_cost),
          line_total: Number(i.line_total),
          product: one(i.products as ProductEmbed | ProductEmbed[] | null),
        })),
        payments: payments
          .map((p) => ({
            id: p.id as string,
            paid_at: p.paid_at as string,
            method: p.method as string,
            amount: Number(p.amount),
            currency: p.currency as Currency,
          }))
          .sort((a, b) => a.paid_at.localeCompare(b.paid_at)),
      }
    },
  })
}
