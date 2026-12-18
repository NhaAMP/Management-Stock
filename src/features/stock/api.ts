import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { dayRangeIso } from '@/lib/dates'
import { one } from '@/lib/postgrest'

export const HISTORY_PAGE_SIZE = 20

export type MovementType =
  | 'opening'
  | 'purchase_in'
  | 'adjustment_in'
  | 'sale_return_in'
  | 'sale_out'
  | 'adjustment_out'
  | 'purchase_return_out'

export const MOVEMENT_TYPES: MovementType[] = [
  'opening',
  'purchase_in',
  'adjustment_in',
  'sale_return_in',
  'sale_out',
  'adjustment_out',
  'purchase_return_out',
]

type ProductEmbed = { sku: string; name: string; name_km: string | null; unit: string }

export interface MovementRow {
  id: string
  created_at: string
  movement_type: MovementType
  quantity_change: number
  balance_after: number | null
  reason: string | null
  note: string | null
  created_by: string | null
  approved_by: string | null
  products: ProductEmbed | null
}

export interface MovementFilters {
  productId: string
  type: MovementType | ''
  from: string
  to: string
  page: number
}

export function useStockMovements(f: MovementFilters) {
  return useQuery({
    queryKey: ['stock-movements', f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let q = db.from('stock_movements').select(
        'id, created_at, movement_type, quantity_change, balance_after, reason, note, created_by, approved_by, products(sku, name, name_km, unit)',
        { count: 'exact' },
      )
      if (f.productId) q = q.eq('product_id', f.productId)
      if (f.type) q = q.eq('movement_type', f.type)
      const { start, end } = dayRangeIso(f.from, f.to)
      if (start) q = q.gte('created_at', start)
      if (end) q = q.lt('created_at', end)

      const offset = (f.page - 1) * HISTORY_PAGE_SIZE
      const { data, error, count } = await q
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + HISTORY_PAGE_SIZE - 1)
      if (error) throw error

      const rows = (data ?? []).map((r: Record<string, unknown>) => ({
        ...r,
        products: one(r.products as ProductEmbed | ProductEmbed[] | null),
      })) as MovementRow[]

      return { rows, total: count ?? 0 }
    },
  })
}

/** user id -> display name */
export function useStaffNames() {
  return useQuery({
    queryKey: ['staff-names'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Record<string, string>> => {
      const { data, error } = await db.rpc('list_staff_names')
      if (error) throw error
      const map: Record<string, string> = {}
      for (const r of (data ?? []) as { id: string; display_name: string }[]) {
        map[r.id] = r.display_name
      }
      return map
    },
  })
}

/** Serial numbers currently in stock for one product. */
export function useInStockSerials(productId: string | null) {
  return useQuery({
    queryKey: ['in-stock-serials', productId],
    enabled: !!productId,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await db
        .from('serial_numbers')
        .select('serial_number')
        .eq('product_id', productId!)
        .eq('status', 'in_stock')
        .order('serial_number')
        .limit(1000)
      if (error) throw error
      return (data ?? []).map((r: { serial_number: string }) => r.serial_number)
    },
  })
}

export type StockOutStatus = 'pending' | 'approved' | 'rejected'

export interface StockOutRequest {
  id: string
  product_id: string
  sku: string
  product_name: string
  product_name_km: string | null
  unit: string
  track_serial: boolean
  quantity: number
  reason: string
  serials: string[] | null
  note: string | null
  status: StockOutStatus
  requested_by: string
  requested_by_name: string | null
  requested_at: string
  approved_by: string | null
  approved_by_name: string | null
  approved_at: string | null
  rejection_reason: string | null
}

export function useStockOutRequests(status: StockOutStatus | '') {
  return useQuery({
    queryKey: ['stock-out-requests', status],
    queryFn: async (): Promise<StockOutRequest[]> => {
      let q = db
        .from('v_stock_out_requests')
        .select('*')
        .order('requested_at', { ascending: false })
        .limit(100)
      if (status) q = q.eq('status', status)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as StockOutRequest[]
    },
  })
}

export function useApproveStockOut() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (requestId: string) => {
      const { data, error } = await db.rpc('approve_stock_out', { p_request_id: requestId })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      for (const key of [
        'stock-out-requests',
        'stock-movements',
        'products',
        'inventory',
        'serials',
        'in-stock-serials',
        'picker',
        'dashboard',
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
  })
}

export function useRejectStockOut() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ requestId, reason }: { requestId: string; reason: string | null }) => {
      const { data, error } = await db.rpc('reject_stock_out', {
        p_request_id: requestId,
        p_reason: reason,
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['stock-out-requests'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
