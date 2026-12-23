// @ts-nocheck - Deno Edge Function (runs on Supabase Edge Runtime, not Node/Vite)
import { createClient } from 'jsr:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server configuration error' }, 500)
  }

  const authHeader = req.headers.get('Authorization')
  const token = authHeader?.replace(/^Bearer\s+/i, '').trim()
  if (!token) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // 1. Verify caller is an active admin
  const { data: callerData, error: callerErr } = await adminClient.auth.getUser(token)
  if (callerErr || !callerData.user) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  const { data: callerProfile, error: profileErr } = await adminClient
    .from('profiles')
    .select('role, is_active')
    .eq('id', callerData.user.id)
    .single()

  if (profileErr || !callerProfile?.is_active || callerProfile.role !== 'admin') {
    return jsonResponse({ error: 'Admin access required' }, 403)
  }

  // 2. Parse & validate payload
  let payload: Record<string, unknown>
  try {
    payload = await req.json()
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400)
  }

  const userId = typeof payload.user_id === 'string' ? payload.user_id.trim() : ''
  const password = typeof payload.password === 'string' ? payload.password : ''

  if (!userId) {
    return jsonResponse({ error: 'User ID is required' }, 400)
  }
  if (password.length < 6) {
    return jsonResponse({ error: 'Password must be at least 6 characters' }, 400)
  }

  // 3. Update user's password directly
  const { error: updateErr } = await adminClient.auth.admin.updateUserById(userId, {
    password,
  })

  if (updateErr) {
    return jsonResponse({ error: updateErr.message }, 400)
  }

  // 4. Force-logout that user from all devices (keep Admin's own session untouched)
  if (userId !== callerData.user.id) {
    const { error: revokeErr } = await adminClient.rpc('revoke_user_sessions', {
      p_user_id: userId,
    })
    if (revokeErr) {
      return jsonResponse({ error: revokeErr.message }, 500)
    }
  }

  return jsonResponse({ ok: true, sessions_revoked: userId !== callerData.user.id }, 200)
})
