import { createClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '@/lib/db'
import { env } from '@/lib/env'

export type ResetOption = 'option_a' | 'option_b' | 'option_c'

export interface SystemBackupRow {
  id: string
  label: string
  reset_option: 'manual' | ResetOption
  created_by: string | null
  created_at: string
  checksum: string
  row_counts: Record<string, number>
}

export interface SystemResetAuditRow {
  id: string
  action: 'backup' | ResetOption | 'restore'
  performed_by: string | null
  performed_at: string
  backup_id: string | null
  summary: Record<string, number>
}

/**
 * Verifies the Admin's password without touching or replacing the active browser session.
 */
export async function verifyAdminPassword(email: string, password: string): Promise<void> {
  const verifier = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  })
  const { error } = await verifier.auth.signInWithPassword({ email, password })
  if (error) {
    throw new Error('INVALID_PASSWORD')
  }
}

export function useSystemBackups() {
  return useQuery({
    queryKey: ['admin', 'system-backups'],
    queryFn: async (): Promise<SystemBackupRow[]> => {
      const { data, error } = await db.rpc('list_system_backups')
      if (error) throw error
      return (data ?? []) as SystemBackupRow[]
    },
  })
}

export function useSystemResetAuditLogs() {
  return useQuery({
    queryKey: ['admin', 'system-reset-audit'],
    queryFn: async (): Promise<SystemResetAuditRow[]> => {
      const { data, error } = await db.rpc('list_system_reset_audit_logs')
      if (error) throw error
      return (data ?? []) as SystemResetAuditRow[]
    },
  })
}

export function useCreateSystemBackup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (label?: string) => {
      const { data, error } = await db.rpc('create_system_backup', {
        p_label: label ?? 'Manual backup',
      })
      if (error) throw error
      return data as { id: string }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'system-backups'] })
      void queryClient.invalidateQueries({ queryKey: ['admin', 'system-reset-audit'] })
    },
  })
}

export async function downloadSystemBackupJson(backupId: string): Promise<void> {
  const { data, error } = await db.rpc('download_system_backup', { p_backup_id: backupId })
  if (error) throw error
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `pos-backup-${backupId.slice(0, 8)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function useExecuteSystemReset() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      option: ResetOption
      confirm: string
      email: string
      password: string
    }) => {
      await verifyAdminPassword(input.email, input.password)
      const { data, error } = await db.rpc('execute_system_reset', {
        p_option: input.option,
        p_confirm: input.confirm,
      })
      if (error) throw error
      return data as {
        ok: boolean
        option: ResetOption
        backup_id: string
        summary: Record<string, number>
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries()
    },
  })
}

export function useRestoreSystemBackup() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      backupId: string
      confirm: string
      email: string
      password: string
    }) => {
      await verifyAdminPassword(input.email, input.password)
      const { data, error } = await db.rpc('restore_system_backup', {
        p_backup_id: input.backupId,
        p_confirm: input.confirm,
      })
      if (error) throw error
      return data as { ok: boolean; backup_id: string; row_counts: Record<string, number> }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries()
    },
  })
}
