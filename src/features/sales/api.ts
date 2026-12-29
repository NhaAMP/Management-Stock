import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Currency } from '@/lib/currency'
import { db } from '@/lib/db'
import { one } from '@/lib/postgrest'
import { cleanSearch } from '@/lib/search'

export const SALES_PAGE_SIZE = 20

export type SaleType = 'retail' | 'wholesale'
export type PaymentStatus = 'unpaid' | 'partial' | 'paid'
export type PaymentMethod = 'cash' | 'bank' | 'other'

export interface PosItem {
  id: string
  sku: string
  name: string
  name_km: string | null
  unit: string
  item_type: 'product' | 'service'
  track_serial: boolean
  barcode: string | null
  sale_price_usd: number
  wholesale_price_usd: number | null
  income_code: string | null
  stock: number
}

export interface CompanySettings {
  company_name: string
  company_name_km: string | null
  address: string | null
  phone: string | null
  email: string | null
  tax_id: string | null
  invoice_footer: string | null
}

export interface PosCustomer {
  id: string
  name: string
  phone: string | null
  sales_count: number
}

export interface SaleResult {
  sale_id: string
  sale_no: string
  currency: Currency
  total_amount: number
  paid_amount: number
  balance: number
  change_amount: number
  change_currency: Currency | null
  payment_status: PaymentStatus
  customer_status: 'walk_in' | 'new' | 'returning'
  duplicate: boolean
}

export interface SaleRow {
  id: string
  sale_no: string
  sale_date: string
  sale_type: SaleType
  currency: Currency
  total_amount: number
  paid_amount: number
  payment_status: PaymentStatus
  status: 'completed' | 'void'
  customer: string | null
}

export interface SaleDetail {
  id: string
  sale_no: string
  sale_date: string
  sale_type: SaleType
  currency: Currency
  exchange_rate: number
  subtotal: number
  discount_amount: number
  total_amount: number
  paid_amount: number
  change_amount: number
  change_currency: Currency | null
  payment_status: PaymentStatus
  customer_was_new: boolean | null
  status: 'completed' | 'void'
  note: string | null
  customer: { name: string; phone: string | null } | null
  items: {
    id: string
    quantity: number
    unit_price: number
    line_total: number
    income_code: string | null
    product: { sku: string; name: string; name_km: string | null; unit: string; item_type: string } | null
  }[]
  payments: {
    id: string
    paid_at: string
    method: PaymentMethod
    amount: number
    currency: Currency
    amount_applied: number
  }[]
}

export async function searchPosItems(
  raw: string,
  itemType: '' | 'product' | 'service' = '',
): Promise<PosItem[]> {
  const term = cleanSearch(raw)
  let q = db
    .from('products')
    .select(
      'id, sku, name, name_km, unit, item_type, track_serial, barcode, sale_price_usd, wholesale_price_usd, categories(income_code), stock_levels(quantity_on_hand)',
    )
    .eq('is_active', true)
    .order('name')
    .limit(24)

  if (itemType) {
    q = q.eq('item_type', itemType)
  }
  if (term) {
    q = q.or(`name.ilike.%${term}%,name_km.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%`)
  }

  const { data, error } = await q
  if (error) throw error

  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: r.id as string,
    sku: r.sku as string,
    name: r.name as string,
    name_km: (r.name_km as string | null) ?? null,
    unit: r.unit as string,
    item_type: r.item_type as 'product' | 'service',
    track_serial: r.track_serial as boolean,
    barcode: (r.barcode as string | null) ?? null,
    sale_price_usd: Number(r.sale_price_usd ?? 0),
    wholesale_price_usd:
      r.wholesale_price_usd != null ? Number(r.wholesale_price_usd) : null,
    income_code:
      one(r.categories as { income_code: string | null } | { income_code: string | null }[] | null)
        ?.income_code ?? null,
    stock: one(r.stock_levels as { quantity_on_hand: number } | { quantity_on_hand: number }[] | null)
      ?.quantity_on_hand ?? 0,
  }))
}

export function useAvailableSerials(productId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['pos', 'serials', productId],
    enabled: !!productId && enabled,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await db
        .from('serial_numbers')
        .select('serial_number')
        .eq('product_id', productId!)
        .eq('status', 'in_stock')
        .order('serial_number')
        .limit(200)
      if (error) throw error
      return (data ?? []).map((r: { serial_number: string }) => r.serial_number)
    },
  })
}

export function usePosCustomers(raw: string) {
  const term = cleanSearch(raw)
  return useQuery({
    queryKey: ['pos', 'customers', term],
    queryFn: async (): Promise<PosCustomer[]> => {
      let q = db
        .from('v_customers')
        .select('id, name, phone, sales_count')
        .eq('is_active', true)
        .order('name')
        .limit(15)
      if (term) {
        q = q.or(`name.ilike.%${term}%,phone.ilike.%${term}%`)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        name: r.name as string,
        phone: (r.phone as string | null) ?? null,
        sales_count: Number(r.sales_count ?? 0),
      }))
    },
  })
}

export interface CreateSaleInput {
  customerId: string | null
  currency: Currency
  saleType: SaleType
  discount: number
  payments: { method: PaymentMethod; currency: Currency; amount: number }[]
  changeCurrency: Currency
  note: string | null
  items: { product_id: string; quantity: number; unit_price: number; serials?: string[] }[]
  idempotencyKey: string
  incomeCode: string | null
  packagePrice: number | null
}

export function useCreateSale() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateSaleInput): Promise<SaleResult> => {
      const { data, error } = await db.rpc('create_sale', {
        p_customer_id: input.customerId,
        p_currency: input.currency,
        p_sale_type: input.saleType,
        p_discount: input.discount,
        p_payments: input.payments,
        p_change_currency: input.changeCurrency,
        p_note: input.note,
        p_items: input.items,
        p_idempotency_key: input.idempotencyKey,
        p_income_code: input.incomeCode,
        p_package_price: input.packagePrice,
      })
      if (error) throw error
      return data as SaleResult
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
      void queryClient.invalidateQueries({ queryKey: ['pos'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['customers'] })
      void queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export interface SaleFilters {
  paymentStatus: PaymentStatus | ''
  saleType: SaleType | ''
  page: number
}

export function useSales(f: SaleFilters) {
  return useQuery({
    queryKey: ['sales', f],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<{ rows: SaleRow[]; total: number }> => {
      let q = db
        .from('sales')
        .select(
          'id, sale_no, sale_date, sale_type, currency, total_amount, paid_amount, payment_status, status, customers(name)',
          { count: 'exact' },
        )
      if (f.paymentStatus) q = q.eq('payment_status', f.paymentStatus)
      if (f.saleType) q = q.eq('sale_type', f.saleType)
      const offset = (f.page - 1) * SALES_PAGE_SIZE
      const { data, error, count } = await q
        .order('sale_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + SALES_PAGE_SIZE - 1)
      if (error) throw error

      const rows: SaleRow[] = (data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        sale_no: r.sale_no as string,
        sale_date: r.sale_date as string,
        sale_type: r.sale_type as SaleType,
        currency: r.currency as Currency,
        total_amount: Number(r.total_amount),
        paid_amount: Number(r.paid_amount),
        payment_status: r.payment_status as PaymentStatus,
        status: r.status as 'completed' | 'void',
        customer: one(r.customers as { name: string } | { name: string }[] | null)?.name ?? null,
      }))
      return { rows, total: count ?? 0 }
    },
  })
}

export function useSaleDetail(id: string | null) {
  return useQuery({
    queryKey: ['sale', id],
    enabled: !!id,
    queryFn: async (): Promise<SaleDetail> => {
      const { data, error } = await db
        .from('sales')
        .select(
          `id, sale_no, sale_date, sale_type, currency, exchange_rate, subtotal, discount_amount,
           total_amount, paid_amount, change_amount, change_currency, payment_status, customer_was_new,
           status, note, customers(name, phone),
           sale_items(id, quantity, unit_price, line_total, income_code, products(sku, name, name_km, unit, item_type)),
           payments(id, paid_at, method, amount, currency, amount_applied)`,
        )
        .eq('id', id!)
        .single()
      if (error) throw error
      const r = data as Record<string, unknown>
      const items = (r.sale_items as Record<string, unknown>[]) ?? []
      const payments = (r.payments as Record<string, unknown>[]) ?? []
      return {
        id: r.id as string,
        sale_no: r.sale_no as string,
        sale_date: r.sale_date as string,
        sale_type: r.sale_type as SaleType,
        currency: r.currency as Currency,
        exchange_rate: Number(r.exchange_rate),
        subtotal: Number(r.subtotal),
        discount_amount: Number(r.discount_amount),
        total_amount: Number(r.total_amount),
        paid_amount: Number(r.paid_amount),
        change_amount: Number(r.change_amount ?? 0),
        change_currency: (r.change_currency as Currency | null) ?? null,
        payment_status: r.payment_status as PaymentStatus,
        customer_was_new: (r.customer_was_new as boolean | null) ?? null,
        status: r.status as 'completed' | 'void',
        note: (r.note as string | null) ?? null,
        customer: one(
          r.customers as { name: string; phone: string | null } | { name: string; phone: string | null }[] | null,
        ),
        items: items.map((i) => ({
          id: i.id as string,
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          line_total: Number(i.line_total),
          income_code: (i.income_code as string | null) ?? null,
          product: one(
            i.products as
              | { sku: string; name: string; name_km: string | null; unit: string; item_type: string }
              | { sku: string; name: string; name_km: string | null; unit: string; item_type: string }[]
              | null,
          ),
        })),
        payments: payments.map((p) => ({
          id: p.id as string,
          paid_at: p.paid_at as string,
          method: p.method as PaymentMethod,
          amount: Number(p.amount),
          currency: p.currency as Currency,
          amount_applied: Number(p.amount_applied),
        })),
      }
    },
  })
}

export function useCompanySettings() {
  return useQuery({
    queryKey: ['company-settings'],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<CompanySettings> => {
      const { data, error } = await db
        .from('company_settings')
        .select('company_name, company_name_km, address, phone, email, tax_id, invoice_footer')
        .eq('id', 1)
        .single()
      if (error) throw error
      return data as CompanySettings
    },
  })
}

export function useAddSalePayment(saleId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      amount: number
      currency: Currency
      method: PaymentMethod
      note?: string | null
    }) => {
      const { data, error } = await db.rpc('add_sale_payment', {
        p_sale_id: saleId,
        p_amount: input.amount,
        p_currency: input.currency,
        p_method: input.method,
        p_note: input.note ?? null,
      })
      if (error) throw error
      return data as SaleResult
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sale', saleId] })
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
      void queryClient.invalidateQueries({ queryKey: ['cashbook', 'income'] })
    },
  })
}

export function useVoidSale(saleId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (reason: string) => {
      const { error } = await db.rpc('void_sale', {
        p_sale_id: saleId,
        p_reason: reason,
      })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sale', saleId] })
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['cashbook', 'income'] })
    },
  })
}

export function useCreateSaleReturn(saleId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      items: { sale_item_id: string; quantity: number; serials?: string[] }[]
      reason: string
      idempotencyKey: string
    }) => {
      const { error } = await db.rpc('create_sale_return', {
        p_sale_id: saleId,
        p_items: input.items,
        p_reason: input.reason,
        p_idempotency_key: input.idempotencyKey,
      })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sale', saleId] })
      void queryClient.invalidateQueries({ queryKey: ['sales'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })
}
