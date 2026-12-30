import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { one } from '@/lib/postgrest'
import { cleanSearch } from '@/lib/search'

export const PAGE_SIZE = 20

export interface ProductRow {
  id: string
  sku: string
  name: string
  name_km: string | null
  category_id: string | null
  brand_id: string | null
  unit: string
  item_type: 'product' | 'service'
  barcode: string | null
  description: string | null
  track_serial: boolean
  low_stock_threshold: number
  sale_price_usd: number
  wholesale_price_usd: number | null
  is_active: boolean
  categories: { name: string; name_km: string | null } | null
  brands: { name: string } | null
  stock_levels: { quantity_on_hand: number } | null
  /** null for staff/viewer: RLS returns nothing for them */
  product_costs: { avg_cost_usd: number; last_cost_usd: number } | null
}

export type ProductStatus = 'active' | 'inactive' | 'all'

export interface ProductFilters {
  search: string
  categoryId: string
  brandId: string
  status: ProductStatus
  page: number
}

const SELECT = `
  id, sku, name, name_km, category_id, brand_id, unit, item_type, barcode, description,
  track_serial, low_stock_threshold, sale_price_usd, wholesale_price_usd, is_active,
  categories(name, name_km), brands(name),
  stock_levels(quantity_on_hand), product_costs(avg_cost_usd, last_cost_usd)
`

export function useProducts(filters: ProductFilters) {
  return useQuery({
    queryKey: ['products', filters],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db.from('products').select(SELECT, { count: 'exact' })

      if (filters.status !== 'all') q = q.eq('is_active', filters.status === 'active')
      if (filters.categoryId) q = q.eq('category_id', filters.categoryId)
      if (filters.brandId) q = q.eq('brand_id', filters.brandId)

      const term = cleanSearch(filters.search)
      if (term) {
        q = q.or(
          `name.ilike.%${term}%,name_km.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%`,
        )
      }

      const from = (filters.page - 1) * PAGE_SIZE
      const { data, error, count } = await q
        .order('name')
        .range(from, from + PAGE_SIZE - 1)
      if (error) throw error

      const rows = (data ?? []).map((r: Record<string, unknown>) => ({
        ...r,
        sale_price_usd: Number(r.sale_price_usd),
        wholesale_price_usd:
          r.wholesale_price_usd != null ? Number(r.wholesale_price_usd) : null,
        categories: one(r.categories as ProductRow['categories']),
        brands: one(r.brands as ProductRow['brands']),
        stock_levels: one(r.stock_levels as ProductRow['stock_levels']),
        product_costs: one(r.product_costs as ProductRow['product_costs']),
      })) as ProductRow[]

      return { rows, total: count ?? 0 }
    },
  })
}

export function useDeleteUnusedProduct() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (productId: string) => {
      const { error } = await db.rpc('delete_unused_product', { p_product_id: productId })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['pos'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
