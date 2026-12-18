import { useTranslation } from 'react-i18next'
import { formatMoney, type Currency } from '@/lib/currency'
import { formatDate } from '@/lib/dates'
import { localName } from '@/lib/localized'
import { useCompanySettings, type SaleDetail } from './api'

export type ReceiptFormat = '80mm' | 'a4'

interface Props {
  sale: SaleDetail
  format: ReceiptFormat
}

export function PrintableReceipt({ sale, format }: Props) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const companyQuery = useCompanySettings()
  const c = companyQuery.data
  const balance = Math.max(0, sale.total_amount - sale.paid_amount)
  const companyName = c ? localName(c.company_name, c.company_name_km, lang) : t('app.name')
  const isCctvPackage = sale.items.some((it) => it.income_code === '0001')

  if (format === '80mm') {
    return (
      <div className="receipt-80mm mx-auto w-[76mm] bg-white p-2 font-mono text-[11px] leading-snug text-black">
        <div className="border-b border-dashed border-black pb-2 text-center">
          <div className="text-sm font-bold">{companyName}</div>
          {c?.address && <div>{c.address}</div>}
          {c?.phone && <div>{t('pos.receipt.tel')}: {c.phone}</div>}
          {c?.tax_id && <div>{t('pos.receipt.taxId')}: {c.tax_id}</div>}
        </div>

        <div className="space-y-0.5 border-b border-dashed border-black py-1.5">
          <div className="flex justify-between">
            <span>{t('pos.receipt.invoiceNo')}:</span>
            <span className="font-bold">{sale.sale_no}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('purchases.date')}:</span>
            <span>{formatDate(sale.sale_date, lang)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('pos.customer')}:</span>
            <span>{sale.customer?.name ?? t('pos.walkInShort')}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('pos.saleType')}:</span>
            <span>{t(`pos.types.${sale.sale_type}`)}</span>
          </div>
        </div>

        <table className="w-full border-b border-dashed border-black py-1.5">
          <thead>
            <tr className="border-b border-dashed border-black text-left">
              <th className="py-1">{t('pos.receipt.item')}</th>
              <th className="py-1 text-right">{t('pos.receipt.qty')}</th>
              {!isCctvPackage && <th className="py-1 text-right">{t('purchases.total')}</th>}
            </tr>
          </thead>
          <tbody>
            {isCctvPackage && (
              <tr>
                <td colSpan={2} className="pt-1 text-[10px] font-bold uppercase">
                  {t('pos.cctvPackage')}
                </td>
              </tr>
            )}
            {sale.items.map((it) => (
              <tr key={it.id} className="align-top">
                <td className="py-1 pr-1">
                  <div>{it.product ? localName(it.product.name, it.product.name_km, lang) : '—'}</div>
                  {!isCctvPackage && (
                    <div className="text-[10px] text-slate-600">
                      @ {formatMoney(it.unit_price, sale.currency, lang)}
                    </div>
                  )}
                </td>
                <td className="py-1 text-right">{it.quantity}</td>
                {!isCctvPackage && (
                  <td className="py-1 text-right font-semibold">
                    {formatMoney(it.line_total, sale.currency, lang)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="space-y-0.5 border-b border-dashed border-black py-1.5">
          <div className="flex justify-between">
            <span>{t('purchases.subtotal')}:</span>
            <span>{formatMoney(sale.subtotal, sale.currency, lang)}</span>
          </div>
          {sale.discount_amount > 0 && (
            <div className="flex justify-between">
              <span>{t('purchases.discount')}:</span>
              <span>-{formatMoney(sale.discount_amount, sale.currency, lang)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold">
            <span>{t('purchases.total')}:</span>
            <span>{formatMoney(sale.total_amount, sale.currency, lang)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('purchases.paid')}:</span>
            <span>{formatMoney(sale.paid_amount, sale.currency, lang)}</span>
          </div>
          {balance > 0 && (
            <div className="flex justify-between font-bold">
              <span>{t('purchases.balance')}:</span>
              <span>{formatMoney(balance, sale.currency, lang)}</span>
            </div>
          )}
          {sale.change_amount > 0 && sale.change_currency && (
            <div className="flex justify-between">
              <span>{t('pos.change')}:</span>
              <span>{formatMoney(sale.change_amount, sale.change_currency, lang)}</span>
            </div>
          )}
        </div>

        <div className="pt-2 text-center text-[10px]">
          <div>{c?.invoice_footer || t('pos.receipt.thankYou')}</div>
        </div>
      </div>
    )
  }

  return (
    <div className="receipt-a4 mx-auto max-w-[200mm] bg-white p-6 text-sm text-slate-900">
      <div className="flex items-start justify-between border-b border-slate-300 pb-4">
        <div className="flex items-start gap-3">
          <img src="/logo.png" alt={companyName} className="h-14 w-auto shrink-0 object-contain" />
          <div>
            <h2 className="text-xl font-bold">{companyName}</h2>
          {c?.address && <p className="text-xs text-slate-600">{c.address}</p>}
          {c?.phone && (
            <p className="text-xs text-slate-600">
              {t('pos.receipt.tel')}: {c.phone}
            </p>
          )}
          {c?.email && <p className="text-xs text-slate-600">{c.email}</p>}
          {c?.tax_id && (
              <p className="text-xs text-slate-600">
                {t('pos.receipt.taxId')}: {c.tax_id}
              </p>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold uppercase tracking-wide text-blue-800">
            {t('pos.receipt.officialInvoice')}
          </div>
          <div className="font-mono text-sm font-semibold">{sale.sale_no}</div>
          <div className="text-xs text-slate-600">{formatDate(sale.sale_date, lang)}</div>
        </div>
      </div>

      <div className="my-4 grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-3 text-xs">
        <div>
          <div className="font-semibold text-slate-500">{t('pos.customer')}</div>
          <div className="mt-0.5 text-sm font-medium">
            {sale.customer
              ? `${sale.customer.name}${sale.customer.phone ? ` (${sale.customer.phone})` : ''}`
              : t('pos.walkInShort')}
          </div>
        </div>
        <div className="text-right">
          <div className="font-semibold text-slate-500">{t('pos.saleType')}</div>
          <div className="mt-0.5 text-sm font-medium">
            {t(`pos.types.${sale.sale_type}`)} · {sale.currency} (1 USD = {sale.exchange_rate} KHR)
          </div>
        </div>
      </div>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b-2 border-slate-300 text-left text-xs uppercase text-slate-600">
            <th className="py-2">#</th>
            <th className="py-2">
              {t('pos.receipt.item')}
              {isCctvPackage ? ` (${t('pos.cctvPackage')})` : ''}
            </th>
            <th className="py-2 text-right">{t('pos.receipt.qty')}</th>
            {!isCctvPackage && <th className="py-2 text-right">{t('pos.unitPrice')}</th>}
            {!isCctvPackage && <th className="py-2 text-right">{t('purchases.total')}</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {sale.items.map((it, idx) => (
            <tr key={it.id}>
              <td className="py-2 text-slate-500">{idx + 1}</td>
              <td className="py-2">
                <div className="font-medium">
                  {it.product ? localName(it.product.name, it.product.name_km, lang) : '—'}
                </div>
                {it.product?.sku && (
                  <div className="font-mono text-xs text-slate-500">{it.product.sku}</div>
                )}
              </td>
              <td className="py-2 text-right">
                {it.quantity} {it.product?.unit ?? ''}
              </td>
              {!isCctvPackage && (
                <td className="py-2 text-right">{formatMoney(it.unit_price, sale.currency, lang)}</td>
              )}
              {!isCctvPackage && (
                <td className="py-2 text-right font-semibold">
                  {formatMoney(it.line_total, sale.currency, lang)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-end">
        <div className="w-64 space-y-1.5 border-t border-slate-300 pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-600">{t('purchases.subtotal')}</span>
            <span>{formatMoney(sale.subtotal, sale.currency, lang)}</span>
          </div>
          {sale.discount_amount > 0 && (
            <div className="flex justify-between">
              <span className="text-slate-600">{t('purchases.discount')}</span>
              <span>-{formatMoney(sale.discount_amount, sale.currency, lang)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-200 pt-1.5 text-base font-bold">
            <span>{t('purchases.total')}</span>
            <span>{formatMoney(sale.total_amount, sale.currency, lang)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">{t('purchases.paid')}</span>
            <span>{formatMoney(sale.paid_amount, sale.currency, lang)}</span>
          </div>
          {balance > 0 && (
            <div className="flex justify-between font-semibold text-red-700">
              <span>{t('purchases.balance')}</span>
              <span>{formatMoney(balance, sale.currency, lang)}</span>
            </div>
          )}
          {sale.change_amount > 0 && sale.change_currency && (
            <div className="flex justify-between text-blue-700">
              <span>{t('pos.change')}</span>
              <span>{formatMoney(sale.change_amount, sale.change_currency as Currency, lang)}</span>
            </div>
          )}
        </div>
      </div>

      {sale.note && (
        <div className="mt-4 rounded border border-slate-200 p-2 text-xs text-slate-600">
          {sale.note}
        </div>
      )}

      <div className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
        {c?.invoice_footer || t('pos.receipt.thankYou')}
      </div>
    </div>
  )
}
