import { supabase } from '@/lib/supabase'

/**
 * Loosely typed handle to the same Supabase client (same session, same RLS).
 * Results are cast to hand-written interfaces where they are used.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabase as any
