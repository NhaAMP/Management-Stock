import { useQuery } from '@tanstack/react-query'
import { db } from '@/lib/db'

export interface Category {
  id: string
  name: string
  name_km: string | null
  is_active: boolean
}

export interface Brand {
  id: string
  name: string
  is_active: boolean
}

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: async (): Promise<Category[]> => {
      const { data, error } = await db
        .from('categories')
        .select('id, name, name_km, is_active')
        .order('name')
      if (error) throw error
      return data as Category[]
    },
  })
}

export function useBrands() {
  return useQuery({
    queryKey: ['brands'],
    queryFn: async (): Promise<Brand[]> => {
      const { data, error } = await db
        .from('brands')
        .select('id, name, is_active')
        .order('name')
      if (error) throw error
      return data as Brand[]
    },
  })
}
