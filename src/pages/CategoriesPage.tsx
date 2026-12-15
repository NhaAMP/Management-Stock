import { useTranslation } from 'react-i18next'
import { MasterDataSection } from '@/features/catalog/MasterDataSection'
import { useBrands, useCategories } from '@/features/catalog/api'
import { useAuth } from '@/features/auth/useAuth'
import { can } from '@/config/permissions'

export default function CategoriesPage() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const canEdit = can(profile?.role, 'manageProducts')
  const categories = useCategories()
  const brands = useBrands()

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-2xl font-bold">{t('catalog.title')}</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        <MasterDataSection
          kind="categories"
          items={categories.data}
          isLoading={categories.isPending}
          isError={categories.isError}
          canEdit={canEdit}
          onRetry={() => void categories.refetch()}
        />
        <MasterDataSection
          kind="brands"
          items={brands.data}
          isLoading={brands.isPending}
          isError={brands.isError}
          canEdit={canEdit}
          onRetry={() => void brands.refetch()}
        />
      </div>
    </div>
  )
}
