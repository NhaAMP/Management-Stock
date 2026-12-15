import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { useAvailableSerials } from './api'

interface Props {
  productId: string | null
  productName: string
  quantity: number
  selected: string[]
  onSave: (serials: string[]) => void
  onClose: () => void
}

export function SerialSelectModal({
  productId,
  productName,
  quantity,
  selected,
  onSave,
  onClose,
}: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={!!productId} onClose={onClose} title={t('pos.selectSerialsTitle', { name: productName })}>
      {productId && (
        <SerialSelectBody
          key={productId}
          productId={productId}
          quantity={quantity}
          initialSelected={selected}
          onSave={onSave}
          onClose={onClose}
        />
      )}
    </Modal>
  )
}

function SerialSelectBody({
  productId,
  quantity,
  initialSelected,
  onSave,
  onClose,
}: {
  productId: string
  quantity: number
  initialSelected: string[]
  onSave: (serials: string[]) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [filter, setFilter] = useState('')
  const [picked, setPicked] = useState<string[]>(initialSelected)
  const serialsQuery = useAvailableSerials(productId, true)

  const available = (serialsQuery.data ?? []).filter((s) =>
    filter.trim() ? s.toLowerCase().includes(filter.trim().toLowerCase()) : true,
  )

  const toggle = (sn: string) => {
    setPicked((prev) =>
      prev.includes(sn) ? prev.filter((x) => x !== sn) : prev.length < quantity ? [...prev, sn] : prev,
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-600">{t('pos.serialsNeeded', { count: quantity })}</span>
        <span className="font-semibold text-blue-700">
          {picked.length} / {quantity}
        </span>
      </div>

      <Input
        label={t('stock.serialFilter')}
        placeholder={t('stock.serialFilter')}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />

      {serialsQuery.isPending && (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      )}

      {serialsQuery.isSuccess && available.length === 0 && (
        <p className="py-4 text-center text-sm text-slate-500">{t('stock.noSerialsInStock')}</p>
      )}

      {available.length > 0 && (
        <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {available.map((sn) => {
            const isSelected = picked.includes(sn)
            const disabled = !isSelected && picked.length >= quantity
            return (
              <label
                key={sn}
                className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50"
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  disabled={disabled}
                  onChange={() => toggle(sn)}
                  className="size-4 rounded border-slate-300 text-blue-700"
                />
                <span className="font-mono">{sn}</span>
              </label>
            )
          })}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          disabled={picked.length !== quantity}
          onClick={() => {
            onSave(picked)
            onClose()
          }}
        >
          {t('common.save')}
        </Button>
      </div>
    </div>
  )
}
