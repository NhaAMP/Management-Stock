import { useQuery } from '@tanstack/react-query'
import { db } from '@/lib/db'

export interface InventoryItem {
  product_id: string
  sku: string
  barcode: string | null
  name: string
  name_km: string | null
  unit: string
  track_serial: boolean
  low_stock_threshold: number
  quantity_on_hand: number
  is_low_stock: boolean
  avg_cost_usd: number | null
  stock_value_usd: number | null
  last_movement_at: string | null
}

export function useInventory(isManagerUp: boolean) {
  return useQuery({
    queryKey: ['inventory', 'overview', isManagerUp],
    queryFn: async (): Promise<InventoryItem[]> => {
      const [invRes, prodRes, movRes, costRes] = await Promise.all([
        db
          .from('v_inventory')
          .select(
            'product_id, sku, name, name_km, unit, track_serial, low_stock_threshold, quantity_on_hand, is_low_stock',
          )
          .eq('is_active', true)
          .order('name'),
        db
          .from('products')
          .select('id, barcode')
          .eq('is_active', true)
          .eq('item_type', 'product'),
        db
          .from('stock_movements')
          .select('product_id, created_at')
          .order('created_at', { ascending: false })
          .limit(2000),
        isManagerUp
          ? db.from('product_costs').select('product_id, avg_cost_usd')
          : Promise.resolve({ data: [], error: null }),
      ])

      if (invRes.error) throw invRes.error
      if (prodRes.error) throw prodRes.error
      if (movRes.error) throw movRes.error
      if (costRes.error) throw costRes.error

      const barcodeMap = new Map<string, string | null>()
      for (const p of (prodRes.data ?? []) as { id: string; barcode: string | null }[]) {
        barcodeMap.set(p.id, p.barcode)
      }

      const lastMoveMap = new Map<string, string>()
      for (const m of (movRes.data ?? []) as { product_id: string; created_at: string }[]) {
        if (!lastMoveMap.has(m.product_id)) {
          lastMoveMap.set(m.product_id, m.created_at)
        }
      }

      const costMap = new Map<string, number>()
      if (isManagerUp) {
        for (const c of (costRes.data ?? []) as { product_id: string; avg_cost_usd: number }[]) {
          costMap.set(c.product_id, Number(c.avg_cost_usd))
        }
      }

      return (invRes.data ?? []).map((r: Record<string, unknown>) => {
        const pid = r.product_id as string
        const qty = Number(r.quantity_on_hand)
        const avgCost = isManagerUp ? (costMap.get(pid) ?? 0) : null
        return {
          product_id: pid,
          sku: r.sku as string,
          barcode: barcodeMap.get(pid) ?? null,
          name: r.name as string,
          name_km: (r.name_km as string | null) ?? null,
          unit: r.unit as string,
          track_serial: Boolean(r.track_serial),
          low_stock_threshold: Number(r.low_stock_threshold),
          quantity_on_hand: qty,
          is_low_stock: Boolean(r.is_low_stock),
          avg_cost_usd: avgCost,
          stock_value_usd: avgCost !== null ? qty * avgCost : null,
          last_movement_at: lastMoveMap.get(pid) ?? null,
        }
      })
    },
  })
}
