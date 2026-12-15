function required(name: keyof ImportMetaEnv): string {
  const value = import.meta.env[name]
  if (!value || value.trim() === '') {
    throw new Error(
      `Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`,
    )
  }
  return value.trim()
}

export const env = {
  supabaseUrl: required('VITE_SUPABASE_URL'),
  supabaseAnonKey: required('VITE_SUPABASE_ANON_KEY'),
}

// Safety net: refuse to run if someone pastes a secret key into the frontend.
// New-style secret keys start with "sb_secret_"; legacy service_role keys are JWTs
// whose payload contains "service_role".
function looksLikeSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  try {
    const payload = key.split('.')[1]
    if (!payload) return false
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return json?.role === 'service_role'
  } catch {
    return false
  }
}

if (looksLikeSecretKey(env.supabaseAnonKey)) {
  throw new Error(
    'SECURITY: A secret/service_role key was found in VITE_SUPABASE_ANON_KEY. ' +
      'Remove it immediately and rotate the key in Supabase.',
  )
}
