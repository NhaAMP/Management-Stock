import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import { can } from '@/config/permissions'
import { useAuth } from '@/features/auth/useAuth'
import { db } from '@/lib/db'
import { emptyToNull, errorKey } from '@/lib/errors'
import { useDebounce } from '@/lib/useDebounce'
import {
  PARTY_PAGE_SIZE,
  useParties,
  type CustomerType,
  type Party,
  type PartyKind,
} from './api'
import { CustomerStatus } from './CustomerStatus'

const emailOk = (v: string) => v === '' || z.string().email().safeParse(v).success

const schema = z.object({
  name: z.string().trim().min(1, 'parties.nameRequired').max(150, 'products.tooLong'),
  contact_person: z.string().trim().max(150, 'products.tooLong'),
  phone: z
    .string()
    .trim()
    .max(30, 'products.tooLong')
    .regex(/^[0-9+\-() ]*$/, 'parties.phoneInvalid')
    .refine((v) => {
      const digits = v.replace(/\D/g, '').length
      return v === '' || (digits >= 8 && digits <= 15)
    }, 'parties.phoneLength'),
  email: z.string().trim().max(150, 'products.tooLong').refine(emailOk, 'parties.emailInvalid'),
  address: z.string().trim().max(300, 'products.tooLong'),
  note: z.string().trim().max(500, 'products.tooLong'),
})
type FormValues = z.infer<typeof schema>

export function PartyManager({ kind }: { kind: PartyKind }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const queryClient = useQueryClient()
  const isSupplier = kind === 'suppliers'
  const canEdit = can(profile?.role, isSupplier ? 'manageSuppliers' : 'manageCustomers')

  const [searchInput, setSearchInput] = useState('')
  const search = useDebounce(searchInput)
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active')
  const [customerType, setCustomerType] = useState<CustomerType>('')
  const [page, setPage] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Party | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const list = useParties(kind, { search, status, customerType, page })
  const rows = list.data?.rows ?? []

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: [kind] })

  const toggle = useMutation({
    mutationFn: async (p: Party) => {
      const { error } = await db.from(kind).update({ is_active: !p.is_active }).eq('id', p.id)
      if (error) throw error
    },
    onSuccess: () => {
      setMessage(null)
      invalidate()
    },
    onError: (err) => setMessage(errorKey(err)),
  })

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t(`parties.${kind}.title`)}</h1>
          <p className="text-sm text-slate-600">{t(`parties.${kind}.subtitle`)}</p>
        </div>
        {canEdit && (
          <Button
            onClick={() => {
              setEditing(null)
              setModalOpen(true)
            }}
          >
            <Plus className="size-4" />
            {t('common.add')}
          </Button>
        )}
      </div>

      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label={t('common.search')}
            placeholder={t('parties.searchPlaceholder')}
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value)
              setPage(1)
            }}
          />
          <Select
            label={t('common.status')}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status)
              setPage(1)
            }}
          >
            <option value="active">{t('common.active')}</option>
            <option value="inactive">{t('common.inactive')}</option>
            <option value="all">{t('common.all')}</option>
          </Select>
          {!isSupplier && (
            <Select
              label={t('parties.type')}
              value={customerType}
              onChange={(e) => {
                setCustomerType(e.target.value as CustomerType)
                setPage(1)
              }}
            >
              <option value="">{t('parties.allCustomers')}</option>
              <option value="new">{t('parties.newCustomer')}</option>
              <option value="returning">{t('parties.returningCustomer')}</option>
            </Select>
          )}
        </div>
      </Card>

      {message && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {t(message)}
        </p>
      )}

      {list.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}
      {list.isError && (
        <Card>
          <div className="space-y-3 py-4 text-center text-sm">
            <p className="text-red-700">{t('common.loadError')}</p>
            <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </Card>
      )}
      {list.isSuccess && rows.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">{t('common.noResults')}</p>
        </Card>
      )}

      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {rows.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <CustomerStatus party={p} />
                  {p.contact_person && (
                    <div className="truncate text-xs text-slate-600">{p.contact_person}</div>
                  )}
                  <div className="text-xs text-slate-500">
                    {[p.phone, p.email].filter(Boolean).join(' · ') || '-'}
                  </div>
                  {p.address && <div className="truncate text-xs text-slate-500">{p.address}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Badge tone={p.is_active ? 'green' : 'slate'}>
                    {p.is_active ? t('common.active') : t('common.inactive')}
                  </Badge>
                  {canEdit && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('common.edit')}
                        onClick={() => {
                          setEditing(p)
                          setModalOpen(true)
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={toggle.isPending && toggle.variables?.id === p.id}
                        onClick={() => toggle.mutate(p)}
                      >
                        {p.is_active ? t('common.deactivate') : t('common.activate')}
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={PARTY_PAGE_SIZE}
            total={list.data?.total ?? 0}
            onChange={setPage}
          />
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t(editing ? `parties.${kind}.edit` : `parties.${kind}.add`)}
      >
        <PartyForm
          key={editing?.id ?? 'new'}
          kind={kind}
          party={editing}
          onCancel={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false)
            setMessage(null)
            invalidate()
          }}
        />
      </Modal>
    </div>
  )
}

function PartyForm({
  kind,
  party,
  onCancel,
  onSaved,
}: {
  kind: PartyKind
  party: Party | null
  onCancel: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const isSupplier = kind === 'suppliers'
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: party?.name ?? '',
      contact_person: party?.contact_person ?? '',
      phone: party?.phone ?? '',
      email: party?.email ?? '',
      address: party?.address ?? '',
      note: party?.note ?? '',
    },
  })

  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const payload: Record<string, string | null> = {
        name: v.name.trim(),
        phone: emptyToNull(v.phone),
        email: emptyToNull(v.email),
        address: emptyToNull(v.address),
        note: emptyToNull(v.note),
      }
      if (isSupplier) payload.contact_person = emptyToNull(v.contact_person)
      const query = party
        ? db.from(kind).update(payload).eq('id', party.id)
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={t('parties.name')}
          autoFocus
          error={errors.name?.message && t(errors.name.message)}
          {...register('name')}
        />
        {isSupplier && (
          <Input
            label={t('parties.contactPerson')}
            error={errors.contact_person?.message && t(errors.contact_person.message)}
            {...register('contact_person')}
          />
        )}
        <Input
          label={t('parties.phone')}
          inputMode="tel"
          error={errors.phone?.message && t(errors.phone.message)}
          {...register('phone')}
        />
        <Input
          label={t('parties.email')}
          inputMode="email"
          error={errors.email?.message && t(errors.email.message)}
          {...register('email')}
        />
      </div>
      <Input
        label={t('parties.address')}
        error={errors.address?.message && t(errors.address.message)}
        {...register('address')}
      />
      <Textarea
        label={t('parties.note')}
        error={errors.note?.message && t(errors.note.message)}
        {...register('note')}
      />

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
