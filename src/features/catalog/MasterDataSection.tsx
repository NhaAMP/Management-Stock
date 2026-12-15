import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Badge } from '@/components/ui/Badge'
import { Spinner } from '@/components/ui/Spinner'
import { db } from '@/lib/db'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'

export interface MasterItem {
  id: string
  name: string
  name_km?: string | null
  is_active: boolean
}

interface Props {
  kind: 'categories' | 'brands'
  items: MasterItem[] | undefined
  isLoading: boolean
  isError: boolean
  canEdit: boolean
  onRetry: () => void
}

const schema = z.object({
  name: z.string().trim().min(1, 'catalog.nameRequired').max(100, 'products.tooLong'),
  name_km: z.string().trim().max(100, 'products.tooLong'),
})
type FormValues = z.infer<typeof schema>

export function MasterDataSection({ kind, items, isLoading, isError, canEdit, onRetry }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const queryClient = useQueryClient()
  const isCategory = kind === 'categories'

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<MasterItem | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: [kind] })
    void queryClient.invalidateQueries({ queryKey: ['products'] })
  }

  const toggle = useMutation({
    mutationFn: async (item: MasterItem) => {
      const { error } = await db.from(kind).update({ is_active: !item.is_active }).eq('id', item.id)
      if (error) throw error
    },
    onSuccess: () => {
      setMessage(null)
      invalidate()
    },
    onError: (err) => setMessage(errorKey(err)),
  })

  const openNew = () => {
    setEditing(null)
    setModalOpen(true)
  }
  const openEdit = (item: MasterItem) => {
    setEditing(item)
    setModalOpen(true)
  }

  const titleKey = isCategory ? 'catalog.categories' : 'catalog.brands'
  const addKey = isCategory ? 'catalog.addCategory' : 'catalog.addBrand'
  const editKey = isCategory ? 'catalog.editCategory' : 'catalog.editBrand'

  return (
    <Card
      title={
        <div className="flex items-center justify-between">
          <span>{t(titleKey)}</span>
          {canEdit && (
            <Button size="sm" onClick={openNew}>
              <Plus className="size-4" />
              {t('common.add')}
            </Button>
          )}
        </div>
      }
    >
      {message && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {t(message)}
        </p>
      )}

      {isLoading && (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      )}

      {isError && (
        <div className="space-y-3 py-4 text-center text-sm">
          <p className="text-red-700">{t('common.loadError')}</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {items && items.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-500">{t('catalog.empty')}</p>
      )}

      {items && items.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">
                  {localName(item.name, item.name_km, lang)}
                </div>
                {isCategory && item.name_km && lang === 'en' && (
                  <div className="truncate text-xs text-slate-500">{item.name_km}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={item.is_active ? 'green' : 'slate'}>
                  {item.is_active ? t('common.active') : t('common.inactive')}
                </Badge>
                {canEdit && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(item)}
                      aria-label={t('common.edit')}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={toggle.isPending && toggle.variables?.id === item.id}
                      onClick={() => toggle.mutate(item)}
                    >
                      {item.is_active ? t('common.deactivate') : t('common.activate')}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t(editing ? editKey : addKey)}
      >
        <MasterForm
          key={editing?.id ?? 'new'}
          kind={kind}
          item={editing}
          withKm={isCategory}
          onCancel={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false)
            setMessage(null)
            invalidate()
          }}
        />
      </Modal>
    </Card>
  )
}

function MasterForm({
  kind,
  item,
  withKm,
  onCancel,
  onSaved,
}: {
  kind: 'categories' | 'brands'
  item: MasterItem | null
  withKm: boolean
  onCancel: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: item?.name ?? '', name_km: item?.name_km ?? '' },
  })

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload: Record<string, string | null> = { name: values.name.trim() }
      if (withKm) payload.name_km = emptyToNull(values.name_km)
      const query = item
        ? db.from(kind).update(payload).eq('id', item.id)
        : db.from(kind).insert(payload)
      const { error } = await query
      if (error) throw error
    },
    onSuccess: onSaved,
    onError: (err) => setFormError(errorKey(err)),
  })

  return (
    <form
      onSubmit={handleSubmit((v) => {
        setFormError(null)
        save.mutate(v)
      })}
      noValidate
      className="space-y-4"
    >
      <Input
        label={t('catalog.name')}
        autoFocus
        error={errors.name?.message && t(errors.name.message)}
        {...register('name')}
      />
      {withKm && (
        <Input
          label={t('catalog.nameKm')}
          error={errors.name_km?.message && t(errors.name_km.message)}
          {...register('name_km')}
        />
      )}

      {formError && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {t(formError)}
        </p>
      )}

      <div className="flex justify-end gap-3">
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
