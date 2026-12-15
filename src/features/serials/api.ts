import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { one } from '@/lib/postgrest'
import { cleanSearch } from '@/lib/search'

export const SERIAL_PAGE_SIZE = 20

export type SerialStatus = 'in_stock' | 'sold' | 'damaged' | 'returned_to_supplier'
export const SERIAL_STATUSES: SerialStatus[] = [
  'in_stock',
  'sold',
  'damaged',
  'returned_to_supplier',
]

type ProductEmbed = { sku: string; name: string; name_km: string | null }
type CustomerEmbed = { name: string }
type SaleEmbed = { sale_no: string; customers: CustomerEmbed | CustomerEmbed[] | null }
type SaleItemEmbed = { sales: SaleEmbed | SaleEmbed[] | null }

export interface SerialRow {
  id: string
  serial_number: string
  status: SerialStatus
  created_at: string
  product: ProductEmbed | null
  sold: { saleNo: string; customerName: string | null } | null
}

export interface SerialFilters {
  search: string
  status: SerialStatus | ''
  page: number
}

export function useSerials(f: SerialFilters) {
  return useQuery({
    queryKey: ['serials', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db.from('serial_numbers').select(
        `id, serial_number, status, created_at,
         products(sku, name, name_km),
         sale_items(sales(sale_no, customers(name)))`,
        { count: 'exact' },
      )
      if (f.status) q = q.eq('status', f.status)
      const term = cleanSearch(f.search)
      if (term) q = q.ilike('serial_number', `%${term}%`)

      const offset = (f.page - 1) * SERIAL_PAGE_SIZE
      const { data, error, count } = await q
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + SERIAL_PAGE_SIZE - 1)
      if (error) throw error

      const rows: SerialRow[] = (data ?? []).map((r: Record<string, unknown>) => {
        const saleItem = one(r.sale_items as SaleItemEmbed | SaleItemEmbed[] | null)
        const sale = one(saleItem?.sales)
        const customer = one(sale?.customers)
        return {
          id: r.id as string,
          serial_number: r.serial_number as string,
          status: r.status as SerialStatus,
          created_at: r.created_at as string,
          product: one(r.products as ProductEmbed | ProductEmbed[] | null),
          sold: sale ? { saleNo: sale.sale_no, customerName: customer?.name ?? null } : null,
        }
      })

      return { rows, total: count ?? 0 }
    },
  })
}
