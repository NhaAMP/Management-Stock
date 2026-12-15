import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Printer } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { formatMoney } from '@/lib/currency'
import { useSaleDetail, type SaleResult } from './api'
import { PrintableReceipt, type ReceiptFormat } from './PrintableReceipt'

interface Props {
  result: SaleResult | null
  onNewSale: () => void
}

export function SaleReceiptModal({ result, onNewSale }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const [format, setFormat] = useState<ReceiptFormat>('80mm')
  const detail = useSaleDetail(result?.sale_id ?? null)

  const printReceipt = (fmt: ReceiptFormat) => {
    setFormat(fmt)
    setTimeout(() => window.print(), 50)
  }

  return (
    <Modal open={!!result} onClose={onNewSale} title={t('pos.receiptTitle')}>
      {result && (
        <div className="space-y-4">
          <div className="print:hidden space-y-4">
            <div className="flex items-center gap-3 rounded-lg bg-green-50 p-3 text-green-900">
              <CheckCircle2 className="size-6 shrink-0 text-green-700" />
              <div>
                <div className="font-mono text-base font-bold">{result.sale_no}</div>
                <div className="text-xs">{t('pos.saleCompleted')}</div>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">{t('pos.customerStatusLabel')}</span>
                <Badge tone={result.customer_status === 'new' ? 'green' : 'slate'}>
                  {t(`pos.customerStatus.${result.customer_status}`)}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{t('purchases.total')}</span>
                <span className="font-semibold">
                  {formatMoney(result.total_amount, result.currency, lang)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{t('purchases.paid')}</span>
                <span>{formatMoney(result.paid_amount, result.currency, lang)}</span>
              </div>
              {result.balance > 0 && (
                <div className="flex justify-between text-red-700">
                  <span>{t('purchases.balance')}</span>
                  <span className="font-semibold">
                    {formatMoney(result.balance, result.currency, lang)}
                  </span>
                </div>
              )}
              {result.change_amount > 0 && result.change_currency && (
                <div className="flex justify-between text-blue-700">
                  <span>{t('pos.change')}</span>
                  <span className="font-semibold">
                    {formatMoney(result.change_amount, result.change_currency, lang)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!detail.data}
                  onClick={() => printReceipt('80mm')}
                >
                  <Printer className="size-4" />
                  {t('pos.print80mm')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!detail.data}
                  onClick={() => printReceipt('a4')}
                >
                  <Printer className="size-4" />
                  {t('pos.printA4')}
                </Button>
              </div>
              <Button onClick={onNewSale}>{t('pos.newSale')}</Button>
            </div>
          </div>

          {detail.isPending && (
            <div className="flex justify-center py-4 print:hidden">
              <Spinner />
            </div>
          )}

          {detail.data && (
            <div className="hidden print:block">
              <PrintableReceipt sale={detail.data} format={format} />
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
