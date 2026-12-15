export type AppRole = 'admin' | 'manager' | 'staff' | 'viewer'

export interface Profile {
  id: string
  full_name: string
  email: string | null
  role: AppRole
  is_active: boolean
}
