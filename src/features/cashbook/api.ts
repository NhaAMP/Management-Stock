import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'
import type { Currency } from '@/lib/currency'

export const CASHBOOK_PAGE_SIZE = 25

export type CashbookAccount = 'cash_usd' | 'cash_khr' | 'aba_bank'
export type CashbookMode = 'cash' | 'transfer' | 'qr' | 'cheque'
export type ApprovalStatus = 'pending' | 'approved'

export interface IncomeEntryRow {
  id: string
  entry_date: string
  type_account: CashbookAccount
  code_invoice: string | null
  income_code: string
  code_name: string
  code_name_km: string | null
  code_posting: 'sales' | 'manual'
  noted: string | null
  cash_in: number
  currency: Currency
  exchange_rate: number
  cash_in_usd: number
  mode: CashbookMode
  sale_id: string | null
  status: 'completed' | 'void'
  created_by: string
  created_by_name: string | null
  created_at: string
  voided_at: string | null
  voided_by: string | null
  voided_by_name: string | null
  void_reason: string | null
}

export interface ExpenseEntryRow {
  id: string
  entry_date: string
  type_account: CashbookAccount
  code_invoice: string | null
  expense_code: string
  code_name: string
  code_name_km: string | null
  group_code: string
  code_kind: 'expense' | 'receivable' | 'non_cash' | 'debt_payment'
  admin_only: boolean
  petty_cash: boolean
  noted: string | null
  cash_in: number
  cash_out: number
  currency: Currency
  exchange_rate: number
  cash_in_usd: number
  cash_out_usd: number
  mode: CashbookMode
  payee_payer: string | null
  approval_status: ApprovalStatus
  approved_by: string | null
  approved_by_name: string | null
  approved_at: string | null
  status: 'completed' | 'void'
  created_by: string
  created_by_name: string | null
  created_at: string
  voided_at: string | null
  voided_by: string | null
  voided_by_name: string | null
  void_reason: string | null
}

export interface IncomeFilters {
  from: string
  to: string
  code: string
  includeVoid: boolean
  page: number
}

export interface ExpenseFilters {
  from: string
  to: string
  code: string
  approvalStatus: ApprovalStatus | ''
  includeVoid: boolean
  page: number
}

export function useIncomeEntries(f: IncomeFilters) {
  return useQuery({
    queryKey: ['cashbook', 'income', f],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<{ rows: IncomeEntryRow[]; total: number }> => {
      let q = db.from('v_income_entries').select('*', { count: 'exact' })
      if (f.from) q = q.gte('entry_date', f.from)
      if (f.to) q = q.lte('entry_date', f.to)
      if (f.code) q = q.eq('income_code', f.code)
      if (!f.includeVoid) q = q.eq('status', 'completed')

      const offset = (f.page - 1) * CASHBOOK_PAGE_SIZE
      const { data, error, count } = await q
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + CASHBOOK_PAGE_SIZE - 1)

      if (error) throw error
      const rows = (data ?? []).map((r: Record<string, unknown>) => ({
        ...(r as unknown as IncomeEntryRow),
        cash_in: Number(r.cash_in),
        exchange_rate: Number(r.exchange_rate),
        cash_in_usd: Number(r.cash_in_usd),
      }))
      return { rows, total: count ?? 0 }
    },
  })
}

export function useExpenseEntries(f: ExpenseFilters) {
  return useQuery({
    queryKey: ['cashbook', 'expense', f],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<{ rows: ExpenseEntryRow[]; total: number }> => {
      let q = db.from('v_expense_entries').select('*', { count: 'exact' })
      if (f.from) q = q.gte('entry_date', f.from)
      if (f.to) q = q.lte('entry_date', f.to)
      if (f.code) q = q.eq('expense_code', f.code)
      if (f.approvalStatus) q = q.eq('approval_status', f.approvalStatus)
      if (!f.includeVoid) q = q.eq('status', 'completed')

      const offset = (f.page - 1) * CASHBOOK_PAGE_SIZE
      const { data, error, count } = await q
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(offset, offset + CASHBOOK_PAGE_SIZE - 1)

      if (error) throw error
      const rows = (data ?? []).map((r: Record<string, unknown>) => ({
        ...(r as unknown as ExpenseEntryRow),
        cash_in: Number(r.cash_in),
        cash_out: Number(r.cash_out),
        exchange_rate: Number(r.exchange_rate),
        cash_in_usd: Number(r.cash_in_usd),
        cash_out_usd: Number(r.cash_out_usd),
      }))
      return { rows, total: count ?? 0 }
    },
  })
}

export interface RecordIncomeInput {
  entryDate: string
  typeAccount: CashbookAccount
  codeInvoice: string | null
  incomeCode: string
  noted: string | null
  cashIn: number
  currency: Currency
  mode: CashbookMode
  idempotencyKey: string
}

export function useRecordIncome() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordIncomeInput) => {
      const { data, error } = await db.rpc('record_income_entry', {
        p_entry_date: input.entryDate,
        p_type_account: input.typeAccount,
        p_code_invoice: input.codeInvoice,
        p_income_code: input.incomeCode,
        p_noted: input.noted,
        p_cash_in: input.cashIn,
        p_currency: input.currency,
        p_mode: input.mode,
        p_idempotency_key: input.idempotencyKey,
      })
      if (error) throw error
      return data as { id: string; duplicate: boolean }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cashbook', 'income'] })
    },
  })
}

export interface RecordExpenseInput {
  entryDate: string
  typeAccount: CashbookAccount
  codeInvoice: string | null
  expenseCode: string
  noted: string | null
  cashIn: number
  cashOut: number
  currency: Currency
  mode: CashbookMode
  payeePayer: string | null
  idempotencyKey: string
}

export function useRecordExpense() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordExpenseInput) => {
      const { data, error } = await db.rpc('record_expense_entry', {
        p_entry_date: input.entryDate,
        p_type_account: input.typeAccount,
        p_code_invoice: input.codeInvoice,
        p_expense_code: input.expenseCode,
        p_noted: input.noted,
        p_cash_in: input.cashIn,
        p_cash_out: input.cashOut,
        p_currency: input.currency,
        p_mode: input.mode,
        p_payee_payer: input.payeePayer,
        p_idempotency_key: input.idempotencyKey,
      })
      if (error) throw error
      return data as { id: string; duplicate: boolean }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cashbook', 'expense'] })
    },
  })
}

export function useApproveExpense() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc('approve_expense_entry', { p_id: id })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cashbook', 'expense'] })
    },
  })
}

export function useVoidEntry(kind: 'income' | 'expense') {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const rpc = kind === 'income' ? 'void_income_entry' : 'void_expense_entry'
      const { error } = await db.rpc(rpc, { p_id: id, p_reason: reason })
      if (error) throw error
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cashbook', kind] })
    },
  })
}
