import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { db } from '@/lib/db'
import { localName } from '@/lib/localized'
import { one } from '@/lib/postgrest'
import { cleanSearch } from '@/lib/search'
import { useDebounce } from '@/lib/useDebounce'

export interface PickerProduct {
  id: string
  sku: string
  name: string
  name_km: string | null
  unit: string
  track_serial: boolean
  barcode: string | null
  stock: number
}

type Level = { quantity_on_hand: number }

async function searchProducts(raw: string): Promise<PickerProduct[]> {
  const term = cleanSearch(raw)
  if (!term) return []
  const { data, error } = await db
    .from('products')
    .select('id, sku, name, name_km, unit, track_serial, barcode, stock_levels(quantity_on_hand)')
    .eq('is_active', true)
    .eq('item_type', 'product')
    .or(
      `name.ilike.%${term}%,name_km.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%`,
    )
    .order('name')
    .limit(8)
  if (error) throw error

  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: r.id as string,
    sku: r.sku as string,
    name: r.name as string,
    name_km: (r.name_km as string | null) ?? null,
    unit: r.unit as string,
    track_serial: r.track_serial as boolean,
    barcode: (r.barcode as string | null) ?? null,
    stock: one(r.stock_levels as Level | Level[] | null)?.quantity_on_hand ?? 0,
  }))
}

interface Props {
  label: string
  value: PickerProduct | null
  onChange: (product: PickerProduct | null) => void
  error?: string
}

export function ProductPicker({ label, value, onChange, error }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const [input, setInput] = useState('')
  const term = useDebounce(input, 250)

  const results = useQuery({
    queryKey: ['picker', term],
    enabled: !value && cleanSearch(term).length > 0,
    queryFn: () => searchProducts(term),
  })

  const choose = (p: PickerProduct) => {
    onChange(p)
    setInput('')
  }

  const onEnter = async () => {
    try {
      const list = await searchProducts(input)
      const q = input.trim().toLowerCase()
      const exact = list.find(
        (p) => p.sku.toLowerCase() === q || (p.barcode ?? '').toLowerCase() === q,
      )
      const chosen = exact ?? (list.length === 1 ? list[0] : null)
      if (chosen) choose(chosen)
    } catch {
      /* the results list below reports errors */
    }
  }

  if (value) {
    return (
      <div className="space-y-1">
        <div className="text-sm font-medium text-slate-700">{label}</div>
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#d6d1c4] bg-[#f5f4ef] p-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">
              {localName(value.name, value.name_km, lang)}
            </div>
            <div className="text-xs text-slate-500">
              <span className="font-mono">{value.sku}</span> ·{' '}
              {t('stock.inStock', { qty: value.stock, unit: value.unit })}
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onChange(null)}>
            {t('stock.change')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <Input
        label={label}
        value={input}
        placeholder={t('stock.searchProduct')}
        autoComplete="off"
        error={error}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void onEnter()
          }
        }}
      />
      {results.isFetching && (
        <div className="flex justify-center py-2">
          <Spinner />
        </div>
      )}
      {results.isError && <p className="text-sm text-red-700">{t('common.loadError')}</p>}
      {results.isSuccess && !results.isFetching && results.data.length === 0 && (
        <p className="text-sm text-slate-500">{t('common.noResults')}</p>
      )}
      {results.data && results.data.length > 0 && (
        <ul className="divide-y divide-[#edeae2] overflow-hidden rounded-lg border border-[#e6e2d8] bg-[#fcfbf8]">
          {results.data.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => choose(p)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-[#f5f4ef]/80"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    {localName(p.name, p.name_km, lang)}
                  </span>
                  <span className="font-mono text-xs text-slate-500">{p.sku}</span>
                </span>
                <span className="shrink-0 text-xs text-slate-600">
                  {p.stock} {p.unit}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
