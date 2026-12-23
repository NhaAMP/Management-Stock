import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { AuthContext, type AuthState } from './auth-context'
import type { Profile } from './types'

function getJwtIssuedAt(accessToken: string): number | null {
  try {
    const part = accessToken.split('.')[1]
    if (!part) return null
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(base64)) as { iat?: number }
    return typeof payload.iat === 'number' ? payload.iat : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionLoading(false)
    })

    // Keep this callback synchronous: do not call other Supabase methods inside it.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession)
      if (event === 'SIGNED_OUT') queryClient.clear()
    })

    return () => subscription.unsubscribe()
  }, [queryClient])

  const userId = session?.user.id ?? null

  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    enabled: !!userId,
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<Profile | null> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, role, is_active, session_revoked_at')
        .eq('id', userId!)
        .maybeSingle()
      if (error) throw error
      return data as Profile | null
    },
  })

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      throw new Error(error.status === 400 ? 'INVALID_CREDENTIALS' : 'SIGN_IN_FAILED')
    }
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    queryClient.clear()
  }, [queryClient])

  const refetchProfile = profileQuery.refetch
  const refreshProfile = useCallback(async () => {
    await refetchProfile()
  }, [refetchProfile])

  const profile = profileQuery.data ?? null

  useEffect(() => {
    if (!session?.access_token || !profile?.session_revoked_at) return
    const iatSec = getJwtIssuedAt(session.access_token)
    const revokedSec = Math.floor(Date.parse(profile.session_revoked_at) / 1000)
    if (iatSec !== null && !Number.isNaN(revokedSec) && iatSec < revokedSec - 2) {
      void supabase.auth.signOut().then(() => queryClient.clear())
    }
  }, [session?.access_token, profile?.session_revoked_at, queryClient])

  const profileError = profileQuery.isError
    ? profileQuery.error.message
    : userId && profileQuery.isSuccess && !profileQuery.data
      ? 'PROFILE_MISSING'
      : null

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading: sessionLoading || (!!userId && profileQuery.isPending),
      profileError,
      signIn,
      signOut,
      refreshProfile,
    }),
    [session, profile, sessionLoading, userId, profileQuery.isPending, profileError, signIn, signOut, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
