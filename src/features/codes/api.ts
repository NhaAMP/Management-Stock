import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'

export interface IncomeCode {
  code: string
  name: string
  name_km: string | null
  note: string | null
  posting: 'sales' | 'manual'
  is_active: boolean
}

export type ExpenseKind = 'expense' | 'receivable' | 'non_cash' | 'debt_payment'

export interface ExpenseGroup {
  code: string
  name: string
  name_km: string | null
}

export interface ExpenseCode {
  code: string
  group_code: string
  name: string
  name_km: string | null
  description: string | null
  kind: ExpenseKind
  admin_only: boolean
  petty_cash: boolean
  is_active: boolean
}

export interface CategoryMap {
  id: string
  name: string
  name_km: string | null
  is_active: boolean
  income_code: string | null
}

export function useIncomeCodes() {
  return useQuery({
    queryKey: ['income-codes'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<IncomeCode[]> => {
      const { data, error } = await db
        .from('income_codes')
        .select('code, name, name_km, note, posting, is_active')
        .order('code')
      if (error) throw error
      return data as IncomeCode[]
    },
  })
}

export function useExpenseCodes() {
  return useQuery({
    queryKey: ['expense-codes'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [groups, codes] = await Promise.all([
        db.from('expense_groups').select('code, name, name_km').order('code'),
        db
          .from('expense_codes')
          .select(
            'code, group_code, name, name_km, description, kind, admin_only, petty_cash, is_active',
          )
          .order('sort_order'),
      ])
      if (groups.error) throw groups.error
      if (codes.error) throw codes.error
      return {
        groups: groups.data as ExpenseGroup[],
        codes: codes.data as ExpenseCode[],
      }
    },
  })
}

export function useCategoryMap() {
  return useQuery({
    queryKey: ['categories', 'income-map'],
    queryFn: async (): Promise<CategoryMap[]> => {
      const { data, error } = await db
        .from('categories')
        .select('id, name, name_km, is_active, income_code')
        .order('name')
      if (error) throw error
      return data as CategoryMap[]
    },
  })
}

export interface SaveIncomeCodeInput {
  mode: 'create' | 'edit'
  code: string
  name: string
  name_km: string | null
  note: string | null
  posting: 'sales' | 'manual'
  is_active: boolean
}

export function useSaveIncomeCode() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveIncomeCodeInput) => {
      if (input.mode === 'create') {
        const { error } = await db.from('income_codes').insert({
          code: input.code,
          name: input.name,
          name_km: input.name_km,
          note: input.note,
          posting: input.posting,
          is_active: input.is_active,
        })
        if (error) throw error
      } else {
        const { error } = await db
          .from('income_codes')
          .update({
            name: input.name,
            name_km: input.name_km,
            note: input.note,
            posting: input.posting,
            is_active: input.is_active,
          })
          .eq('code', input.code)
        if (error) throw error
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['income-codes'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
  })
}

export interface SaveExpenseCodeInput {
  mode: 'create' | 'edit'
  code: string
  group_code: string
  name: string
  name_km: string | null
  description: string | null
  kind: ExpenseKind
  admin_only: boolean
  petty_cash: boolean
  is_active: boolean
}

export function useSaveExpenseCode() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveExpenseCodeInput) => {
      if (input.mode === 'create') {
        const { error } = await db.from('expense_codes').insert({
          code: input.code,
          group_code: input.group_code,
          name: input.name,
          name_km: input.name_km,
          description: input.description,
          kind: input.kind,
          admin_only: input.admin_only,
          petty_cash: input.petty_cash,
          is_active: input.is_active,
        })
        if (error) throw error
      } else {
        const { error } = await db
          .from('expense_codes')
          .update({
            group_code: input.group_code,
            name: input.name,
            name_km: input.name_km,
            description: input.description,
            kind: input.kind,
            admin_only: input.admin_only,
            petty_cash: input.petty_cash,
            is_active: input.is_active,
          })
          .eq('code', input.code)
        if (error) throw error
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['expense-codes'] })
    },
  })
}

export function useDeleteUnusedIncomeCode() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (code: string) => {
      const { error } = await db.rpc('delete_unused_income_code', { p_code: code })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['income-codes'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
    },
  })
}
