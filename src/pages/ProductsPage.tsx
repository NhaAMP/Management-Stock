import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { can } from '@/config/permissions'
import { useAuth } from '@/features/auth/useAuth'
import { useBrands, useCategories } from '@/features/catalog/api'
import { useCurrentRate } from '@/features/currency/useCurrentRate'
import {
  PAGE_SIZE,
  useDeleteUnusedProduct,
  useProducts,
  type ProductRow,
  type ProductStatus,
} from '@/features/products/api'
import { ProductFormModal } from '@/features/products/ProductFormModal'
import { ProductImportModal } from '@/features/products/ProductImportModal'
import { convertMoney, formatMoney } from '@/lib/currency'
import { errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { useDebounce } from '@/lib/useDebounce'

export default function ProductsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const queryClient = useQueryClient()
  const canEdit = can(profile?.role, 'manageProducts')
  const isAdmin = profile?.role === 'admin'
  const showCost = can(profile?.role, 'viewPurchasesAndCosts')

  const [searchInput, setSearchInput] = useState('')
  const search = useDebounce(searchInput)
  const [categoryId, setCategoryId] = useState('')
  const [brandId, setBrandId] = useState('')
  const [status, setStatus] = useState<ProductStatus>('active')
  const [page, setPage] = useState(1)

  const [modalOpen, setModalOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [editing, setEditing] = useState<ProductRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProductRow | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  const categories = useCategories()
  const brands = useBrands()
  const rate = useCurrentRate()
  const products = useProducts({ search, categoryId, brandId, status, page })
  const deleteProduct = useDeleteUnusedProduct()

  const rows = products.data?.rows ?? []
  const total = products.data?.total ?? 0

  const openNew = () => {
    setEditing(null)
    setModalOpen(true)
  }
  const openEdit = (p: ProductRow) => {
    setEditing(p)
    setModalOpen(true)
  }

  const priceKhr = (usd: number) =>
    rate.data ? formatMoney(convertMoney(usd, 'USD', 'KHR', rate.data), 'KHR', lang) : null

  const stockLabel = (p: ProductRow) =>
    p.item_type === 'service' ? '—' : `${p.stock_levels?.quantity_on_hand ?? 0} ${p.unit}`

  const stockBadge = (p: ProductRow) => {
    if (p.item_type === 'service') return null
    const qty = p.stock_levels?.quantity_on_hand ?? 0
    if (qty === 0) return <Badge tone="red">{t('products.outOfStock')}</Badge>
    if (qty <= p.low_stock_threshold) return <Badge tone="amber">{t('products.lowStock')}</Badge>
    return null
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('products.title')}</h1>
          <p className="text-sm text-slate-600">{t('products.subtitle')}</p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="size-4" />
              <span className="hidden sm:inline">{t('products.import.button')}</span>
            </Button>
            <Button onClick={openNew}>
              <Plus className="size-4" />
              <span className="hidden sm:inline">{t('products.add')}</span>
              <span className="sm:hidden">{t('common.add')}</span>
            </Button>
          </div>
        )}
      </div>

      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-[2.1rem] size-4 text-slate-400" />
            <Input
              label={t('common.search')}
              placeholder={t('products.searchPlaceholder')}
              className="pl-9"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value)
                setPage(1)
              }}
            />
          </div>
          <Select
            label={t('products.category')}
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value)
              setPage(1)
            }}
          >
            <option value="">{t('products.allCategories')}</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {localName(c.name, c.name_km, lang)}
              </option>
            ))}
          </Select>
          <Select
            label={t('products.brand')}
            value={brandId}
            onChange={(e) => {
              setBrandId(e.target.value)
              setPage(1)
            }}
          >
            <option value="">{t('products.allBrands')}</option>
            {(brands.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
          <Select
            label={t('common.status')}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ProductStatus)
              setPage(1)
            }}
          >
            <option value="active">{t('common.active')}</option>
            <option value="inactive">{t('common.inactive')}</option>
            <option value="all">{t('common.all')}</option>
          </Select>
        </div>
      </Card>

      {flash && (
        <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          {flash}
        </p>
      )}

      {products.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}

      {products.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void products.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}

      {products.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('common.noResults')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e6e2d8] bg-[#efede6] text-xs uppercase text-[#4b5563]">
                <tr>
                  <th className="px-4 py-3">{t('products.sku')}</th>
                  <th className="px-4 py-3">{t('products.name')}</th>
                  <th className="px-4 py-3">{t('products.category')}</th>
                  <th className="px-4 py-3">{t('products.brand')}</th>
                  <th className="px-4 py-3 text-right">{t('products.stock')}</th>
                  <th className="px-4 py-3 text-right">{t('products.salePrice')}</th>
                  {showCost && <th className="px-4 py-3 text-right">{t('products.avgCost')}</th>}
                  <th className="px-4 py-3">{t('common.status')}</th>
                  {canEdit && <th className="px-4 py-3" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">{p.sku}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{localName(p.name, p.name_km, lang)}</div>
                      <div className="flex flex-wrap gap-1">
                        {p.item_type === 'service' && (
                          <Badge tone="amber">{t('products.service')}</Badge>
                        )}
                        {p.track_serial && <Badge tone="blue">{t('products.serial')}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {p.categories ? localName(p.categories.name, p.categories.name_km, lang) : '-'}
                    </td>
                    <td className="px-4 py-3">{p.brands?.name ?? '-'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="font-medium">{stockLabel(p)}</div>
                      {stockBadge(p)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div>{formatMoney(p.sale_price_usd, 'USD', lang)}</div>
                      <div className="text-xs text-slate-500">{priceKhr(p.sale_price_usd)}</div>
                    </td>
                    {showCost && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {p.product_costs
                          ? formatMoney(Number(p.product_costs.avg_cost_usd), 'USD', lang)
                          : '-'}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <Badge tone={p.is_active ? 'green' : 'slate'}>
                        {p.is_active ? t('common.active') : t('common.inactive')}
                      </Badge>
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEdit(p)}
                            aria-label={t('common.edit')}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setDeleteError(null)
                                setFlash(null)
                                setDeleteTarget(p)
                              }}
                              aria-label={t('products.deleteUnused')}
                              title={t('products.deleteUnused')}
                            >
                              <Trash2 className="size-4 text-rose-700" />
                            </Button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {rows.map((p) => (
              <Card key={p.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{localName(p.name, p.name_km, lang)}</div>
                    <div className="font-mono text-xs text-slate-500">{p.sku}</div>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(p)}
                        aria-label={t('common.edit')}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setDeleteError(null)
                            setFlash(null)
                            setDeleteTarget(p)
                          }}
                          aria-label={t('products.deleteUnused')}
                          title={t('products.deleteUnused')}
                        >
                          <Trash2 className="size-4 text-rose-700" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge tone={p.is_active ? 'green' : 'slate'}>
                    {p.is_active ? t('common.active') : t('common.inactive')}
                  </Badge>
                  {p.item_type === 'service' && <Badge tone="amber">{t('products.service')}</Badge>}
                  {p.track_serial && <Badge tone="blue">{t('products.serial')}</Badge>}
                  {stockBadge(p)}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">{t('products.stock')}</dt>
                    <dd className="font-medium">{stockLabel(p)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">{t('products.salePrice')}</dt>
                    <dd className="font-medium">{formatMoney(p.sale_price_usd, 'USD', lang)}</dd>
                    <dd className="text-xs text-slate-500">{priceKhr(p.sale_price_usd)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">{t('products.category')}</dt>
                    <dd>
                      {p.categories ? localName(p.categories.name, p.categories.name_km, lang) : '-'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">{t('products.brand')}</dt>
                    <dd>{p.brands?.name ?? '-'}</dd>
                  </div>
                  {showCost && (
                    <div>
                      <dt className="text-xs text-slate-500">{t('products.avgCost')}</dt>
                      <dd>
                        {p.product_costs
                          ? formatMoney(Number(p.product_costs.avg_cost_usd), 'USD', lang)
                          : '-'}
                      </dd>
                    </div>
                  )}
                </dl>
              </Card>
            ))}
          </div>

          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
        </>
      )}

      <ProductFormModal
        open={modalOpen}
        product={editing}
        onClose={() => setModalOpen(false)}
        onSaved={() => {
          setModalOpen(false)
          void queryClient.invalidateQueries({ queryKey: ['products'] })
        }}
      />

      <ProductImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void queryClient.invalidateQueries({ queryKey: ['products'] })
        }}
      />

      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title={t('products.deleteConfirmTitle')}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-[#efede6] p-3 text-sm">
              <div className="font-medium text-[#1f2937]">
                {localName(deleteTarget.name, deleteTarget.name_km, lang)}
              </div>
              <div className="font-mono text-xs text-[#6b7280]">{deleteTarget.sku}</div>
            </div>
            <p className="text-sm text-[#4b5563]">{t('products.deleteConfirmBody')}</p>
            {deleteError && (
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                {t(deleteError)}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                loading={deleteProduct.isPending}
                onClick={() => {
                  setDeleteError(null)
                  deleteProduct.mutate(deleteTarget.id, {
                    onSuccess: () => {
                      setDeleteTarget(null)
                      setFlash(t('products.deleted'))
                    },
                    onError: (err) => setDeleteError(errorKey(err)),
                  })
                }}
              >
                {t('products.deleteUnused')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
