import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
}

export function Pagination({ page, pageSize, total, onChange }: PaginationProps) {
  const { t } = useTranslation()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0) return null

  return (
    <div className="flex items-center justify-between gap-3 text-sm text-[#6b7280]">
      <span>{t('common.items', { total })}</span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label={t('common.previous')}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span>{t('common.pageOf', { page, pages })}</span>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
          aria-label={t('common.next')}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  )
}
