import { useQuery } from '@tanstack/react-query'
import { db } from '@/lib/db'

/** Latest exchange rate: KHR per 1 USD. */
export function useCurrentRate() {
  return useQuery({
    queryKey: ['exchange-rate', 'current'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await db
        .from('exchange_rates')
        .select('khr_per_usd')
        .order('rate_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data ? Number(data.khr_per_usd) : null
    },
  })
}
