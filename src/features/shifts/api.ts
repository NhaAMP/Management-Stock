import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'

export interface ShiftRow {
  id: string
  cashier_id: string
  cashier_name: string | null
  status: 'open' | 'closed'
  opened_at: string
  closed_at: string | null
  opening_usd: number
  opening_khr: number
  expected_usd: number | null
  expected_khr: number | null
  counted_usd: number | null
  counted_khr: number | null
  diff_usd: number | null
  diff_khr: number | null
  note: string | null
}

export function useShifts() {
  return useQuery({
    queryKey: ['shifts'],
    queryFn: async (): Promise<ShiftRow[]> => {
      const { data, error } = await db
        .from('v_shifts')
        .select('*')
        .order('opened_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return (data ?? []).map((r: Record<string, unknown>) => ({
        ...(r as unknown as ShiftRow),
        opening_usd: Number(r.opening_usd),
        opening_khr: Number(r.opening_khr),
        expected_usd: r.expected_usd != null ? Number(r.expected_usd) : null,
        expected_khr: r.expected_khr != null ? Number(r.expected_khr) : null,
        counted_usd: r.counted_usd != null ? Number(r.counted_usd) : null,
        counted_khr: r.counted_khr != null ? Number(r.counted_khr) : null,
        diff_usd: r.diff_usd != null ? Number(r.diff_usd) : null,
        diff_khr: r.diff_khr != null ? Number(r.diff_khr) : null,
      }))
    },
  })
}

export function useOpenShift() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { openingUsd: number; openingKhr: number; note: string | null }) => {
      const { data, error } = await db.rpc('open_shift', {
        p_opening_usd: input.openingUsd,
        p_opening_khr: input.openingKhr,
        p_note: input.note,
      })
      if (error) throw error
      return data as { id: string }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['shifts'] })
    },
  })
}

export function useCloseShift() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { countedUsd: number; countedKhr: number; note: string | null }) => {
      const { data, error } = await db.rpc('close_shift', {
        p_counted_usd: input.countedUsd,
        p_counted_khr: input.countedKhr,
        p_note: input.note,
      })
      if (error) throw error
      return data as {
        id: string
        expected_usd: number
        expected_khr: number
        counted_usd: number
        counted_khr: number
        diff_usd: number
        diff_khr: number
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['shifts'] })
    },
  })
}
