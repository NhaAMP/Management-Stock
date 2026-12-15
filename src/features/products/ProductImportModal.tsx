import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { downloadExcelCsv } from '@/features/reports/exportCsv'
import { db } from '@/lib/db'
import { errorKey } from '@/lib/errors'

interface Props {
  open: boolean
  onClose: () => void
  onImported: () => void
}

interface ImportPayloadRow {
  sku: string
  name: string
  name_km: string | null
  item_type: string
  category: string | null
  brand: string | null
  unit: string
  barcode: string | null
  sale_price_usd: number
  wholesale_price_usd: number | null
  low_stock_threshold: number
  track_serial: boolean
  opening_qty: number
  opening_unit_cost: number
}

interface ImportRowResult {
  row: number
  sku: string
  name: string
  status: 'will_import' | 'imported' | 'skipped'
  reason: string | null
}

interface ImportResponse {
  dry_run: boolean
  total: number
  imported: number
  skipped: number
  rows: ImportRowResult[]
}

const TEMPLATE_HEADERS = [
  'SKU',
  'Name',
  'Name (Khmer)',
  'Type',
  'Category',
  'Brand',
  'Unit',
  'Barcode',
  'Sale price (USD)',
  'Wholesale price (USD)',
  'Low stock level',
  'Track serial',
  'Opening qty',
  'Opening unit cost',
]

function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let cur: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cur.push(cell.trim())
      cell = ''
    } else if (ch === '\r' && clean[i + 1] === '\n') {
      cur.push(cell.trim())
      rows.push(cur)
      cur = []
      cell = ''
      i++
    } else if (ch === '\n' || ch === '\r') {
      cur.push(cell.trim())
      rows.push(cur)
      cur = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || cur.length > 0) {
    cur.push(cell.trim())
    rows.push(cur)
  }
  return rows.filter((r) => r.some((c) => c !== ''))
}

function normalizeHeader(h: string): keyof ImportPayloadRow | null {
  const k = h.toLowerCase().replace(/[^a-z0-9]+/g, '')
  if (k === 'sku') return 'sku'
  if (k === 'name' || k === 'productname') return 'name'
  if (k === 'namekhmer' || k === 'namekm' || k === 'khmername') return 'name_km'
  if (k === 'type' || k === 'itemtype') return 'item_type'
  if (k === 'category') return 'category'
  if (k === 'brand') return 'brand'
  if (k === 'unit') return 'unit'
  if (k === 'barcode') return 'barcode'
  if (k === 'salepriceusd' || k === 'saleprice' || k === 'sellingpriceusd') return 'sale_price_usd'
  if (k === 'wholesalepriceusd' || k === 'wholesaleprice') return 'wholesale_price_usd'
  if (k === 'lowstocklevel' || k === 'lowstockthreshold') return 'low_stock_threshold'
  if (k === 'trackserial' || k === 'serial') return 'track_serial'
  if (k === 'openingqty' || k === 'openingquantity') return 'opening_qty'
  if (k === 'openingunitcost' || k === 'openingcost') return 'opening_unit_cost'
  return null
}

function parseBool(v: string): boolean {
  const s = v.trim().toLowerCase()
  return s === 'true' || s === 'yes' || s === '1' || s === 'y'
}

export function ProductImportModal({ open, onClose, onImported }: Props) {
  const { t } = useTranslation()
  return (
    <Modal open={open} onClose={onClose} title={t('products.import.title')}>
      {open && <ProductImportBody onClose={onClose} onImported={onImported} />}
    </Modal>
  )
}

function ProductImportBody({ onClose, onImported }: Omit<Props, 'open'>) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [parsedRows, setParsedRows] = useState<ImportPayloadRow[]>([])
  const [fileName, setFileName] = useState('')
  const [checkResult, setCheckResult] = useState<ImportResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runImport = useMutation({
    mutationFn: async (dryRun: boolean): Promise<ImportResponse> => {
      const { data, error: err } = await db.rpc('import_products', {
        p_rows: parsedRows,
        p_dry_run: dryRun,
      })
      if (err) throw err
      return data as ImportResponse
    },
    onSuccess: (res) => {
      setError(null)
      setCheckResult(res)
      if (!res.dry_run && res.imported > 0) {
        void queryClient.invalidateQueries({ queryKey: ['products'] })
        void queryClient.invalidateQueries({ queryKey: ['inventory'] })
        onImported()
      }
    },
    onError: (err) => setError(errorKey(err)),
  })

  const handleFile = async (file: File | undefined) => {
    setError(null)
    setCheckResult(null)
    if (!file) return
    setFileName(file.name)
    try {
      const text = await file.text()
      const matrix = parseCsvMatrix(text)
      if (matrix.length < 2) {
        setParsedRows([])
        setError('products.import.emptyFile')
        return
      }
      const headerKeys = matrix[0].map(normalizeHeader)
      const mapped: ImportPayloadRow[] = matrix.slice(1).map((cols) => {
        const get = (key: keyof ImportPayloadRow) => {
          const idx = headerKeys.indexOf(key)
          return idx >= 0 ? (cols[idx] ?? '') : ''
        }
        const wsStr = get('wholesale_price_usd')
        return {
          sku: get('sku'),
          name: get('name'),
          name_km: get('name_km') || null,
          item_type: get('item_type') || 'product',
          category: get('category') || null,
          brand: get('brand') || null,
          unit: get('unit') || 'pcs',
          barcode: get('barcode') || null,
          sale_price_usd: Number(get('sale_price_usd') || 0),
          wholesale_price_usd: wsStr === '' ? null : Number(wsStr),
          low_stock_threshold: Number(get('low_stock_threshold') || 5),
          track_serial: parseBool(get('track_serial')),
          opening_qty: Number(get('opening_qty') || 0),
          opening_unit_cost: Number(get('opening_unit_cost') || 0),
        }
      })
      setParsedRows(mapped)
    } catch {
      setError('products.import.parseError')
    }
  }

  const downloadTemplate = () => {
    downloadExcelCsv('product-import-template.csv', TEMPLATE_HEADERS, [
      ['CAM-001', '2MP Dome Camera', '', 'product', '', '', 'pcs', '', '25.00', '20.00', '5', 'no', '10', '15.00'],
      ['SRV-001', 'Installation Service', '', 'service', '', '', 'job', '', '30.00', '', '0', 'no', '0', '0'],
    ])
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        <span>{t('products.import.hint')}</span>
        <Button variant="secondary" size="sm" onClick={downloadTemplate}>
          <Download className="size-3.5" />
          {t('products.import.downloadTemplate')}
        </Button>
      </div>

      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 p-5 text-sm text-slate-700 hover:border-blue-500 hover:bg-blue-50/40">
        <FileSpreadsheet className="size-5 text-blue-700" />
        <span>{fileName || t('products.import.chooseFile')}</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />
      </label>

      {parsedRows.length > 0 && !checkResult && (
        <p className="text-sm text-slate-700">
          {t('products.import.rowsReady', { count: parsedRows.length })}
        </p>
      )}

      {error && <p className="text-sm text-red-700">{t(error)}</p>}

      {checkResult && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="green">
              {t(checkResult.dry_run ? 'products.import.willImportCount' : 'products.import.importedCount', {
                count: checkResult.imported,
              })}
            </Badge>
            <Badge tone={checkResult.skipped > 0 ? 'amber' : 'slate'}>
              {t('products.import.skippedCount', { count: checkResult.skipped })}
            </Badge>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-2.5 py-1.5">#</th>
                  <th className="px-2.5 py-1.5">{t('products.sku')}</th>
                  <th className="px-2.5 py-1.5">{t('products.name')}</th>
                  <th className="px-2.5 py-1.5">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {checkResult.rows.map((r) => (
                  <tr key={r.row}>
                    <td className="px-2.5 py-1.5 text-slate-500">{r.row}</td>
                    <td className="px-2.5 py-1.5 font-mono">{r.sku || '—'}</td>
                    <td className="px-2.5 py-1.5">{r.name || '—'}</td>
                    <td className="px-2.5 py-1.5">
                      {r.status === 'skipped' ? (
                        <span className="text-red-700">
                          {t('products.import.skipped')}:{' '}
                          {t(`products.import.reasons.${r.reason ?? 'GENERIC'}`)}
                        </span>
                      ) : (
                        <span className="font-medium text-green-700">
                          {t(`products.import.${r.status}`)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
        {parsedRows.length > 0 && (!checkResult || checkResult.dry_run) && (
          <Button
            variant="secondary"
            disabled={runImport.isPending}
            onClick={() => runImport.mutate(true)}
          >
            {t('products.import.checkFile')}
          </Button>
        )}
        {checkResult?.dry_run && checkResult.imported > 0 && (
          <Button disabled={runImport.isPending} onClick={() => runImport.mutate(false)}>
            <Upload className="size-4" />
            {t('products.import.importValid', { count: checkResult.imported })}
          </Button>
        )}
      </div>
    </div>
  )
}
