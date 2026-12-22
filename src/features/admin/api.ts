import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AppRole } from '@/features/auth/types'
import type { Currency } from '@/lib/currency'
import { db } from '@/lib/db'
import { supabase } from '@/lib/supabase'

export interface UserProfileRow {
  id: string
  full_name: string
  email: string | null
  role: AppRole
  is_active: boolean
  created_at: string
}

export interface FullCompanySettings {
  id: number
  company_name: string
  company_name_km: string | null
  address: string | null
  phone: string | null
  email: string | null
  tax_id: string | null
  invoice_footer: string | null
  default_currency: Currency
}

export interface ExchangeRateRow {
  id: string
  rate_date: string
  khr_per_usd: number
  created_at: string
}

export function useUsers() {
  return useQuery({
    queryKey: ['admin', 'users'],
    queryFn: async (): Promise<UserProfileRow[]> => {
      const { data, error } = await db
        .from('profiles')
        .select('id, full_name, email, role, is_active, created_at')
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as UserProfileRow[]
    },
  })
}

export function useUpdateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      id: string
      full_name?: string
      role: AppRole
      is_active: boolean
    }) => {
      const { error } = await db
        .from('profiles')
        .update({
          ...(input.full_name !== undefined ? { full_name: input.full_name } : {}),
          role: input.role,
          is_active: input.is_active,
        })
        .eq('id', input.id)
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export interface CreateUserInput {
  full_name: string
  email: string
  password: string
  role: AppRole
  is_active: boolean
}

export function useCreateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateUserInput) => {
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: input,
      })
      if (error) {
        let message = error.message
        try {
          const ctx = (error as { context?: Response }).context
          if (ctx) {
            const parsed = (await ctx.json()) as { error?: string }
            if (parsed?.error) message = parsed.error
          }
        } catch {
          // keep fallback error.message
        }
        throw new Error(message)
      }
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })
}

export function useAdminResetPassword() {
  return useMutation({
    mutationFn: async (input: { user_id: string; password: string }) => {
      const { data, error } = await supabase.functions.invoke('admin-reset-password', {
        body: input,
      })
      if (error) {
        let message = error.message
        try {
          const ctx = (error as { context?: Response }).context
          if (ctx) {
            const parsed = (await ctx.json()) as { error?: string }
            if (parsed?.error) message = parsed.error
          }
        } catch {
          // keep fallback error.message
        }
        throw new Error(message)
      }
      return data
    },
  })
}

export function useFullCompanySettings() {
  return useQuery({
    queryKey: ['admin', 'company-settings'],
    queryFn: async (): Promise<FullCompanySettings> => {
      const { data, error } = await db
        .from('company_settings')
        .select(
          'id, company_name, company_name_km, address, phone, email, tax_id, invoice_footer, default_currency',
        )
        .eq('id', 1)
        .single()
      if (error) throw error
      return data as FullCompanySettings
    },
  })
}

export function useUpdateCompanySettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: Omit<FullCompanySettings, 'id'>) => {
      const { error } = await db.from('company_settings').update(input).eq('id', 1)
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'company-settings'] })
      void queryClient.invalidateQueries({ queryKey: ['company-settings'] })
    },
  })
}

export function useExchangeRates() {
  return useQuery({
    queryKey: ['exchange-rate', 'history'],
    queryFn: async (): Promise<ExchangeRateRow[]> => {
      const { data, error } = await db
        .from('exchange_rates')
        .select('id, rate_date, khr_per_usd, created_at')
        .order('rate_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(30)
      if (error) throw error
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        rate_date: r.rate_date as string,
        khr_per_usd: Number(r.khr_per_usd),
        created_at: r.created_at as string,
      }))
    },
  })
}

export function useAddExchangeRate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { rate_date: string; khr_per_usd: number }) => {
      const { error } = await db.from('exchange_rates').insert(input)
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exchange-rate'] })
    },
  })
}
