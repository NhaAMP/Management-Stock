import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { db } from '@/lib/db'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { convertMoney, formatMoney, roundMoney } from '@/lib/currency'
import { useBrands, useCategories } from '@/features/catalog/api'
import { useCurrentRate } from '@/features/currency/useCurrentRate'
import type { ProductRow } from './api'

const schema = z.object({
  item_type: z.enum(['product', 'service']),
  sku: z.string().trim().min(1, 'products.skuRequired').max(64, 'products.tooLong'),
  name: z.string().trim().min(1, 'products.nameRequired').max(200, 'products.tooLong'),
  name_km: z.string().trim().max(200, 'products.tooLong'),
  category_id: z.string(),
  brand_id: z.string(),
  unit: z.string().trim().min(1, 'products.unitRequired').max(20, 'products.tooLong'),
  barcode: z.string().trim().max(64, 'products.tooLong'),
  description: z.string().trim().max(1000, 'products.tooLong'),
  track_serial: z.boolean(),
  low_stock_threshold: z.string().trim().regex(/^\d{1,6}$/, 'products.thresholdInvalid'),
  sale_price_usd: z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, 'products.priceInvalid'),
  wholesale_price_usd: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{1,12}(\.\d{1,2})?$/.test(v), 'products.priceInvalid'),
  is_active: z.boolean(),
})
type FormValues = z.infer<typeof schema>

interface Props {
  open: boolean
  product: ProductRow | null
  onClose: () => void
  onSaved: () => void
}

export function ProductFormModal({ open, product, onClose, onSaved }: Props) {
  const { t } = useTranslation()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(product ? 'products.edit' : 'products.add')}
    >
      <ProductForm
        key={product?.id ?? 'new'}
        product={product}
        onCancel={onClose}
        onSaved={onSaved}
      />
    </Modal>
  )
}

function ProductForm({
  product,
  onCancel,
  onSaved,
}: {
  product: ProductRow | null
  onCancel: () => void
  onSaved: () => void
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const categories = useCategories()
  const brands = useBrands()
  const rate = useCurrentRate()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      item_type: product?.item_type ?? 'product',
      sku: product?.sku ?? '',
      name: product?.name ?? '',
      name_km: product?.name_km ?? '',
      category_id: product?.category_id ?? '',
      brand_id: product?.brand_id ?? '',
      unit: product?.unit ?? 'pcs',
      barcode: product?.barcode ?? '',
      description: product?.description ?? '',
      track_serial: product?.track_serial ?? false,
      low_stock_threshold: String(product?.low_stock_threshold ?? 5),
      sale_price_usd: product ? String(product.sale_price_usd) : '',
      wholesale_price_usd:
        product?.wholesale_price_usd != null ? String(product.wholesale_price_usd) : '',
      is_active: product?.is_active ?? true,
    },
  })

  const isService = watch('item_type') === 'service'

  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const service = v.item_type === 'service'
      const payload = {
        item_type: v.item_type,
        sku: v.sku.trim(),
        name: v.name.trim(),
        name_km: emptyToNull(v.name_km),
        category_id: v.category_id || null,
        brand_id: v.brand_id || null,
        unit: v.unit.trim(),
        barcode: emptyToNull(v.barcode),
        description: emptyToNull(v.description),
        track_serial: service ? false : v.track_serial,
        low_stock_threshold: service ? 0 : Number(v.low_stock_threshold),
        sale_price_usd: roundMoney(Number(v.sale_price_usd), 'USD'),
        wholesale_price_usd:
          v.wholesale_price_usd.trim() === ''
            ? null
            : roundMoney(Number(v.wholesale_price_usd), 'USD'),
        is_active: v.is_active,
      }
      const query = product
        ? db.from('products').update(payload).eq('id', product.id)
        : db.from('products').insert(payload)
      const { error } = await query
      if (error) throw error
    },
    onSuccess: onSaved,
    onError: (err) => setFormError(errorKey(err)),
  })

  const categoryOptions = (categories.data ?? []).filter(
    (c) => c.is_active || c.id === product?.category_id,
  )
  const brandOptions = (brands.data ?? []).filter(
    (b) => b.is_active || b.id === product?.brand_id,
  )

  const priceText = watch('sale_price_usd')
  const priceValid = /^\d{1,12}(\.\d{1,2})?$/.test(priceText.trim())
  const khrPreview =
    priceValid && rate.data
      ? t('products.inKhr', {
          amount: formatMoney(convertMoney(Number(priceText), 'USD', 'KHR', rate.data), 'KHR', lang),
          rate: rate.data.toLocaleString(lang === 'km' ? 'km-KH' : 'en-US'),
        })
      : null

  return (
    <form
      onSubmit={handleSubmit((v) => {
        setFormError(null)
        save.mutate(v)
      })}
      noValidate
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {product ? (
          <div className="space-y-1">
            <div className="text-sm font-medium text-slate-700">{t('products.itemType')}</div>
            <div className="flex h-10 items-center text-sm">
              {t(product.item_type === 'service' ? 'products.typeService' : 'products.typeProduct')}
            </div>
          </div>
        ) : (
          <Select label={t('products.itemType')} {...register('item_type')}>
            <option value="product">{t('products.typeProduct')}</option>
            <option value="service">{t('products.typeService')}</option>
          </Select>
        )}
        <Input
          label={t('products.sku')}
          autoCapitalize="characters"
          error={errors.sku?.message && t(errors.sku.message)}
          {...register('sku')}
        />
        <Input
          label={t('products.barcode')}
          inputMode="numeric"
          error={errors.barcode?.message && t(errors.barcode.message)}
          {...register('barcode')}
        />
        <Input
          label={t('products.name')}
          error={errors.name?.message && t(errors.name.message)}
          {...register('name')}
        />
        <Input
          label={t('products.nameKm')}
          error={errors.name_km?.message && t(errors.name_km.message)}
          {...register('name_km')}
        />
        <Select label={t('products.category')} {...register('category_id')}>
          <option value="">{t('products.noCategory')}</option>
          {categoryOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {localName(c.name, c.name_km, lang)}
            </option>
          ))}
        </Select>
        <Select label={t('products.brand')} {...register('brand_id')}>
          <option value="">{t('products.noBrand')}</option>
          {brandOptions.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        <Input
          label={t('products.unit')}
          error={errors.unit?.message && t(errors.unit.message)}
          {...register('unit')}
        />
        {!isService && (
          <Input
            label={t('products.lowStockThreshold')}
            inputMode="numeric"
            error={errors.low_stock_threshold?.message && t(errors.low_stock_threshold.message)}
            {...register('low_stock_threshold')}
          />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Input
            label={t('products.salePrice')}
            inputMode="decimal"
            placeholder="0.00"
            error={errors.sale_price_usd?.message && t(errors.sale_price_usd.message)}
            {...register('sale_price_usd')}
          />
          {khrPreview && <p className="mt-1 text-sm text-slate-500">{khrPreview}</p>}
        </div>
        <Input
          label={t('products.wholesalePrice')}
          inputMode="decimal"
          placeholder={t('products.wholesalePlaceholder')}
          error={errors.wholesale_price_usd?.message && t(errors.wholesale_price_usd.message)}
          {...register('wholesale_price_usd')}
        />
      </div>

      <Textarea
        label={t('products.description')}
        error={errors.description?.message && t(errors.description.message)}
        {...register('description')}
      />

      <div className="space-y-3">
        {!isService && (
          <Checkbox
            label={t('products.trackSerial')}
            hint={t('products.trackSerialHint')}
            {...register('track_serial')}
          />
        )}
        <Checkbox label={t('common.active')} {...register('is_active')} />
      </div>

      {isService && <p className="text-sm text-slate-500">{t('products.serviceHint')}</p>}

      {formError && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {t(formError)}
        </p>
      )}

      <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </Button>
      </div>
    </form>
  )
}
