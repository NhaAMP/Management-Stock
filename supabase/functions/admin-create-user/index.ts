// @ts-nocheck - Deno Edge Function (runs on Supabase Edge Runtime, not Node/Vite)
import { createClient } from 'jsr:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const VALID_ROLES = new Set(['admin', 'manager', 'staff', 'viewer'])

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

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
  const password = typeof payload.password === 'string' ? payload.password : ''
  const fullName = typeof payload.full_name === 'string' ? payload.full_name.trim() : ''
  const role = typeof payload.role === 'string' ? payload.role : 'staff'
  const isActive = typeof payload.is_active === 'boolean' ? payload.is_active : true

  if (!email || !email.includes('@')) {
    return jsonResponse({ error: 'Valid email is required' }, 400)
  }
  if (password.length < 6) {
    return jsonResponse({ error: 'Password must be at least 6 characters' }, 400)
  }
  if (!fullName) {
    return jsonResponse({ error: 'Full name is required' }, 400)
  }
  if (!VALID_ROLES.has(role)) {
    return jsonResponse({ error: 'Invalid role' }, 400)
  }

  // 3. Create auth user (auto-confirmed so they can sign in right away)
  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })

  if (createErr || !created.user) {
    return jsonResponse({ error: createErr?.message ?? 'Failed to create user' }, 400)
  }

  // 4. Ensure profile has the exact name, role, and active status
  const { error: upsertErr } = await adminClient.from('profiles').upsert(
    {
      id: created.user.id,
      email,
      full_name: fullName,
      role,
      is_active: isActive,
    },
    { onConflict: 'id' },
  )

  if (upsertErr) {
    return jsonResponse({ error: upsertErr.message }, 400)
  }

  return jsonResponse(
    {
      user: {
        id: created.user.id,
        email,
        full_name: fullName,
        role,
        is_active: isActive,
      },
    },
    201,
  )
})
