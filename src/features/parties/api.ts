import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { cleanSearch } from '@/lib/search'

export const PARTY_PAGE_SIZE = 20

export type PartyKind = 'customers' | 'suppliers'
export type CustomerType = '' | 'new' | 'returning'

export interface Party {
  id: string
  name: string
  contact_person?: string | null
  phone: string | null
  email: string | null
  address: string | null
  note: string | null
  is_active: boolean
  sales_count?: number
  first_sale_date?: string | null
  last_sale_date?: string | null
  total_spent_usd?: number
}

const COLUMNS: Record<PartyKind, string> = {
  customers:
    'id, name, phone, email, address, note, is_active, sales_count, first_sale_date, last_sale_date, total_spent_usd',
  suppliers: 'id, name, contact_person, phone, email, address, note, is_active',
}

export interface PartyFilters {
  search: string
  status: 'active' | 'inactive' | 'all'
  customerType: CustomerType
  page: number
}

export function useParties(kind: PartyKind, f: PartyFilters) {
  return useQuery({
    queryKey: [kind, f],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const source = kind === 'customers' ? 'v_customers' : 'suppliers'
      let q = db.from(source).select(COLUMNS[kind], { count: 'exact' })

      if (f.status !== 'all') q = q.eq('is_active', f.status === 'active')
      if (kind === 'customers' && f.customerType === 'new') q = q.eq('sales_count', 0)
      if (kind === 'customers' && f.customerType === 'returning') q = q.gt('sales_count', 0)

      const term = cleanSearch(f.search)
      if (term) {
        const parts = [`name.ilike.%${term}%`, `phone.ilike.%${term}%`]
        if (kind === 'suppliers') parts.push(`contact_person.ilike.%${term}%`)
        const digits = term.replace(/\D/g, '')
        if (kind === 'customers' && digits.length >= 3) parts.push(`phone_key.ilike.%${digits}%`)
        q = q.or(parts.join(','))
      }

      const offset = (f.page - 1) * PARTY_PAGE_SIZE
      const { data, error, count } = await q
        .order('name')
        .range(offset, offset + PARTY_PAGE_SIZE - 1)
      if (error) throw error

      const rows = (data ?? []).map((r: Record<string, unknown>) =>
        kind === 'customers'
          ? { ...r, sales_count: Number(r.sales_count), total_spent_usd: Number(r.total_spent_usd) }
          : r,
      ) as unknown as Party[]

      return { rows, total: count ?? 0 }
    },
  })
}

/** Active suppliers for dropdowns. */
export function useSupplierOptions() {
  return useQuery({
    queryKey: ['suppliers', 'options'],
    queryFn: async (): Promise<{ id: string; name: string }[]> => {
      const { data, error } = await db
        .from('suppliers')
        .select('id, name')
        .eq('is_active', true)
        .order('name')
        .limit(500)
      if (error) throw error
      return data as { id: string; name: string }[]
    },
  })
}
