import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Minus, PauseCircle, Play, Plus, Search, Trash2, User, WifiOff } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Textarea'
import { useAuth } from '@/features/auth/useAuth'
import { useIncomeCodes } from '@/features/codes/api'
import { useCurrentRate } from '@/features/currency/useCurrentRate'
import {
  searchPosItems,
  useCreateSale,
  usePosCustomers,
  type PaymentMethod,
  type PosItem,
  type SaleResult,
  type SaleType,
} from '@/features/sales/api'
import { SaleReceiptModal } from '@/features/sales/SaleReceiptModal'
import { SerialSelectModal } from '@/features/sales/SerialSelectModal'
import { formatMoney, type Currency } from '@/lib/currency'
import { emptyToNull, errorKey } from '@/lib/errors'
import { localName } from '@/lib/localized'
import { minorToAmount, parseMinor } from '@/lib/money'
import { useDebounce } from '@/lib/useDebounce'
import { cn } from '@/lib/cn'

interface CartLine {
  item: PosItem
  quantity: number
  unitPrice: number
  serials: string[]
}

interface PaymentLine {
  id: string
  method: PaymentMethod
  currency: Currency
  amount: string
}

interface HeldCart {
  id: string
  savedAt: string
  label: string
  customerId: string
  currency: Currency
  saleType: SaleType
  incomeCode?: string
  packagePriceText?: string
  discountText: string
  note: string
  cart: CartLine[]
}

const HELD_CARTS_KEY = 'pos_held_carts_v1'

function loadHeldCarts(): HeldCart[] {
  try {
    const raw = localStorage.getItem(HELD_CARTS_KEY)
    return raw ? (JSON.parse(raw) as HeldCart[]) : []
  } catch {
    return []
  }
}

function saveHeldCarts(list: HeldCart[]) {
  try {
    localStorage.setItem(HELD_CARTS_KEY, JSON.stringify(list))
  } catch {
    /* ignore storage quota errors */
  }
}

function itemUsdPrice(item: PosItem, saleType: SaleType): number {
  if (saleType === 'wholesale' && item.wholesale_price_usd != null) {
    return item.wholesale_price_usd
  }
  return item.sale_price_usd
}

function listPriceInCurrency(usd: number, currency: Currency, rate: number): number {
  if (currency === 'USD') return Number(usd.toFixed(2))
  return Math.round((usd * rate) / 100) * 100
}

function convertToInvoiceCurrency(
  amount: number,
  from: Currency,
  to: Currency,
  rate: number,
): number {
  if (from === to) return amount
  if (from === 'USD') return Math.round(amount * rate)
  return Number((amount / rate).toFixed(2))
}

export default function PosPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'km' ? 'km' : 'en'
  const { profile } = useAuth()
  const isManagerUp = profile?.role === 'admin' || profile?.role === 'manager'

  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  useEffect(() => {
    const onUp = () => setOnline(true)
    const onDown = () => setOnline(false)
    window.addEventListener('online', onUp)
    window.addEventListener('offline', onDown)
    return () => {
      window.removeEventListener('online', onUp)
      window.removeEventListener('offline', onDown)
    }
  }, [])

  const rateQuery = useCurrentRate()
  const rate = rateQuery.data ?? 4100

  const [itemSearch, setItemSearch] = useState('')
  const [itemTypeFilter, setItemTypeFilter] = useState<'' | 'product' | 'service'>('')
  const debouncedItem = useDebounce(itemSearch, 200)
  const incomeCodesQuery = useIncomeCodes()
  const itemsQuery = useQuery({
    queryKey: ['pos', 'items', debouncedItem, itemTypeFilter],
    queryFn: () => searchPosItems(debouncedItem, itemTypeFilter),
  })

  const [custSearch, setCustSearch] = useState('')
  const debouncedCust = useDebounce(custSearch, 200)
  const customersQuery = usePosCustomers(debouncedCust)
  const [customerId, setCustomerId] = useState<string>('')

  const [currency, setCurrency] = useState<Currency>('USD')
  const [saleType, setSaleType] = useState<SaleType>('retail')
  const [incomeCode, setIncomeCode] = useState('')
  const [packagePriceText, setPackagePriceText] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [discountText, setDiscountText] = useState('')
  const [payments, setPayments] = useState<PaymentLine[]>([
    { id: crypto.randomUUID(), method: 'cash', currency: 'USD', amount: '' },
  ])
  const [changeCurrency, setChangeCurrency] = useState<Currency>('USD')
  const [note, setNote] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>(() => loadHeldCarts())

  const [serialModalLine, setSerialModalLine] = useState<CartLine | null>(null)
  const [receipt, setReceipt] = useState<SaleResult | null>(null)

  const createSale = useCreateSale()

  const selectedCustomer = (customersQuery.data ?? []).find((c) => c.id === customerId) ?? null

  const handleCurrencySwitch = (next: Currency) => {
    setCurrency(next)
    setChangeCurrency(next)
    setCart((prev) =>
      prev.map((l) => ({
        ...l,
        unitPrice: listPriceInCurrency(itemUsdPrice(l.item, saleType), next, rate),
      })),
    )
    setPayments((prev) =>
      prev.length === 1 && prev[0].amount === '' ? [{ ...prev[0], currency: next }] : prev,
    )
  }

  const handleSaleTypeSwitch = (next: SaleType) => {
    setSaleType(next)
    setCart((prev) =>
      prev.map((l) => ({
        ...l,
        unitPrice: listPriceInCurrency(itemUsdPrice(l.item, next), currency, rate),
      })),
    )
  }

  const addToCart = (item: PosItem) => {
    setError(null)
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.item.id === item.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 }
        return next
      }
      return [
        ...prev,
        {
          item,
          quantity: 1,
          unitPrice: listPriceInCurrency(itemUsdPrice(item, saleType), currency, rate),
          serials: [],
        },
      ]
    })
  }

  const updateLine = (productId: string, patch: Partial<CartLine>) => {
    setCart((prev) =>
      prev.map((l) => {
        if (l.item.id !== productId) return l
        const next = { ...l, ...patch }
        if (next.serials.length > next.quantity) {
          next.serials = next.serials.slice(0, next.quantity)
        }
        return next
      }),
    )
  }

  const removeLine = (productId: string) => {
    setCart((prev) => prev.filter((l) => l.item.id !== productId))
  }

  const holdCurrentCart = () => {
    if (cart.length === 0) return
    const label =
      selectedCustomer?.name ??
      `${cart.length} ${t('pos.itemsShort')} (${formatMoney(total, currency, lang)})`
    const next: HeldCart[] = [
      {
        id: crypto.randomUUID(),
        savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        label,
        customerId,
        currency,
        saleType,
        incomeCode,
        packagePriceText,
        discountText,
        note,
        cart,
      },
      ...heldCarts,
    ].slice(0, 10)
    setHeldCarts(next)
    saveHeldCarts(next)
    resetSale()
  }

  const resumeHeldCart = (held: HeldCart) => {
    setCustomerId(held.customerId)
    setCurrency(held.currency)
    setChangeCurrency(held.currency)
    setSaleType(held.saleType)
    setIncomeCode(held.incomeCode ?? '')
    setPackagePriceText(held.packagePriceText ?? '')
    setDiscountText(held.discountText)
    setNote(held.note)
    setCart(held.cart)
    setPayments([{ id: crypto.randomUUID(), method: 'cash', currency: held.currency, amount: '' }])
    setIdempotencyKey(crypto.randomUUID())
    setError(null)
    const next = heldCarts.filter((h) => h.id !== held.id)
    setHeldCarts(next)
    saveHeldCarts(next)
  }

  const discardHeldCart = (id: string) => {
    const next = heldCarts.filter((h) => h.id !== id)
    setHeldCarts(next)
    saveHeldCarts(next)
  }

  const isCctvPackage = incomeCode === '0001'
  const packagePriceMinor =
    !isCctvPackage
      ? 0
      : packagePriceText.trim() === ''
        ? null
        : parseMinor(packagePriceText, currency)
  const packagePriceVal =
    isCctvPackage && packagePriceMinor !== null ? minorToAmount(packagePriceMinor, currency) : 0

  const subtotal = isCctvPackage
    ? packagePriceVal
    : cart.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0)
  const discountMinor = discountText.trim() === '' ? 0 : parseMinor(discountText, currency)
  const discountVal = discountMinor !== null ? minorToAmount(discountMinor, currency) : 0
  const total = Math.max(0, subtotal - discountVal)

  const paidInInvoiceCurrency = payments.reduce((sum, p) => {
    const m = p.amount.trim() === '' ? 0 : parseMinor(p.amount, p.currency)
    if (!m || m <= 0) return sum
    const amt = minorToAmount(m, p.currency)
    return sum + convertToInvoiceCurrency(amt, p.currency, currency, rate)
  }, 0)

  const balance = Math.max(0, total - paidInInvoiceCurrency)
  const overpaidInv = Math.max(0, paidInInvoiceCurrency - total)
  const estimatedChange =
    overpaidInv > 0 ? convertToInvoiceCurrency(overpaidInv, currency, changeCurrency, rate) : 0

  const fillExactTotal = () => {
    setPayments([
      {
        id: crypto.randomUUID(),
        method: 'cash',
        currency,
        amount: currency === 'KHR' ? String(Math.round(total)) : total.toFixed(2),
      },
    ])
  }

  const resetSale = () => {
    setCart([])
    setCustomerId('')
    setIncomeCode('')
    setPackagePriceText('')
    setDiscountText('')
    setNote('')
    setPayments([{ id: crypto.randomUUID(), method: 'cash', currency, amount: '' }])
    setIdempotencyKey(crypto.randomUUID())
    setError(null)
    setReceipt(null)
  }

  const submitSale = () => {
    if (!online) return setError('errors.offline')
    if (cart.length === 0) return setError('pos.emptyCartError')
    if (isCctvPackage && (packagePriceMinor === null || packagePriceVal < 0)) {
      return setError('pos.packagePriceRequired')
    }
    if (discountMinor === null || discountVal > subtotal) {
      return setError('errors.invalidAmount')
    }

    for (const l of cart) {
      if (l.quantity < 1) return setError('errors.invalidAmount')
      if (l.item.item_type === 'product' && l.item.track_serial && l.serials.length !== l.quantity) {
        return setError('errors.serialCountMismatch')
      }
    }

    const parsedPayments: { method: PaymentMethod; currency: Currency; amount: number }[] = []
    for (const p of payments) {
      if (p.amount.trim() === '') continue
      const m = parseMinor(p.amount, p.currency)
      if (m === null || m <= 0) return setError('errors.invalidAmount')
      parsedPayments.push({
        method: p.method,
        currency: p.currency,
        amount: minorToAmount(m, p.currency),
      })
    }

    if (!customerId && paidInInvoiceCurrency < total) {
      return setError('errors.customerRequiredForCredit')
    }

    setError(null)
    createSale.mutate(
      {
        customerId: customerId || null,
        currency,
        saleType,
        discount: discountVal,
        payments: parsedPayments,
        changeCurrency,
        note: emptyToNull(note),
        items: cart.map((l) => ({
          product_id: l.item.id,
          quantity: l.quantity,
          unit_price: l.unitPrice,
          ...(l.item.track_serial ? { serials: l.serials } : {}),
        })),
        idempotencyKey,
        incomeCode: incomeCode || null,
        packagePrice: isCctvPackage ? packagePriceVal : null,
      },
      {
        onSuccess: (res) => setReceipt(res),
        onError: (err) => setError(errorKey(err)),
      },
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="print:hidden space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">{t('pos.title')}</h1>
            <p className="text-sm text-slate-600">{t('pos.subtitle', { rate })}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              label=""
              aria-label={t('purchases.currency')}
              value={currency}
              onChange={(e) => handleCurrencySwitch(e.target.value as Currency)}
            >
              <option value="USD">USD ($)</option>
              <option value="KHR">KHR (៛)</option>
            </Select>
            <Select
              label=""
              aria-label={t('pos.saleType')}
              value={saleType}
              onChange={(e) => handleSaleTypeSwitch(e.target.value as SaleType)}
            >
              <option value="retail">{t('pos.types.retail')}</option>
              <option value="wholesale">{t('pos.types.wholesale')}</option>
            </Select>
            {cart.length > 0 && (
              <Button variant="secondary" size="sm" onClick={holdCurrentCart}>
                <PauseCircle className="size-4" />
                {t('pos.holdCart')}
              </Button>
            )}
          </div>
        </div>

        {!online && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            <WifiOff className="size-4 shrink-0" />
            <span>{t('pos.offlineBanner')}</span>
          </div>
        )}

        {heldCarts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs">
            <span className="font-semibold text-amber-900">
              {t('pos.heldCarts', { count: heldCarts.length })}:
            </span>
            {heldCarts.map((h) => (
              <span
                key={h.id}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-[#fcfbf8] px-2 py-1"
              >
                <button
                  type="button"
                  onClick={() => resumeHeldCart(h)}
                  className="inline-flex items-center gap-1 font-medium text-[#0f766e] hover:underline"
                >
                  <Play className="size-3" />
                  {h.label} · {h.savedAt}
                </button>
                <button
                  type="button"
                  onClick={() => discardHeldCart(h.id)}
                  className="ml-1 text-slate-400 hover:text-red-600"
                  aria-label={t('common.cancel')}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Product & Service Catalog */}
          <div className="space-y-3 lg:col-span-7">
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder={t('pos.searchPlaceholder')}
                    className="h-10 w-full rounded-lg border border-[#d6d1c4] bg-[#fcfbf8] pl-9 pr-3 text-sm focus:border-[#0f766e] focus:outline-none"
                  />
                </div>
                <div
                  role="tablist"
                  className="inline-flex h-10 shrink-0 items-center rounded-lg border border-[#d6d1c4] bg-[#f5f4ef] p-0.5"
                >
                  {(
                    [
                      { id: '', label: t('common.all') },
                      { id: 'product', label: t('pos.filterProducts') },
                      { id: 'service', label: t('pos.filterServices') },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id || 'all'}
                      type="button"
                      role="tab"
                      aria-selected={itemTypeFilter === tab.id}
                      onClick={() => setItemTypeFilter(tab.id)}
                      className={cn(
                        'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                        itemTypeFilter === tab.id
                          ? 'bg-[#0f766e] text-white'
                          : 'text-[#374151] hover:bg-[#ebe8df]',
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {itemsQuery.isPending && (
                <div className="flex justify-center py-8">
                  <Spinner />
                </div>
              )}

              {itemsQuery.data && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {itemsQuery.data.map((item) => {
                    const price = listPriceInCurrency(
                      itemUsdPrice(item, saleType),
                      currency,
                      rate,
                    )
                    const outOfStock = item.item_type === 'product' && item.stock <= 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={outOfStock}
                        onClick={() => addToCart(item)}
                        className="flex flex-col justify-between rounded-lg border border-[#e6e2d8] bg-[#fcfbf8] p-3 text-left transition-colors hover:border-[#0f766e] hover:bg-teal-50/40 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-medium text-slate-900">
                              {localName(item.name, item.name_km, lang)}
                            </div>
                            <div className="font-mono text-xs text-slate-500">{item.sku}</div>
                          </div>
                          <Badge
                            tone={
                              item.item_type === 'service' ? 'blue' : outOfStock ? 'red' : 'slate'
                            }
                          >
                            {item.item_type === 'service'
                              ? t('pos.service')
                              : t('pos.inStock', { qty: item.stock })}
                          </Badge>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-sm font-semibold text-[#0f766e]">
                          <span>{formatMoney(price, currency, lang)}</span>
                          {saleType === 'wholesale' && item.wholesale_price_usd != null && (
                            <span className="text-[11px] font-normal text-slate-500">
                              {t('pos.types.wholesale')}
                            </span>
                          )}
                        </div>
                      </button>
                    )
                  })}
                  {itemsQuery.data.length === 0 && (
                    <p className="col-span-2 py-6 text-center text-sm text-slate-500">
                      {t('common.noResults')}
                    </p>
                  )}
                </div>
              )}
            </Card>
          </div>

          {/* Right: Cart & Checkout */}
          <div className="space-y-3 lg:col-span-5">
            <Card title={t('pos.cart')}>
              {/* Customer selector */}
              <div className="mb-3 space-y-2 border-b border-slate-100 pb-3">
                <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <User className="size-3.5" />
                    {t('pos.customer')}
                  </span>
                  {selectedCustomer ? (
                    <Badge tone={selectedCustomer.sales_count === 0 ? 'green' : 'blue'}>
                      {t(
                        selectedCustomer.sales_count === 0
                          ? 'pos.customerStatus.new'
                          : 'pos.customerStatus.returning',
                      )}
                    </Badge>
                  ) : (
                    <Badge tone="slate">{t('pos.customerStatus.walk_in')}</Badge>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    label=""
                    aria-label={t('pos.searchCustomer')}
                    placeholder={t('pos.searchCustomer')}
                    value={custSearch}
                    onChange={(e) => setCustSearch(e.target.value)}
                  />
                  <Select
                    label=""
                    aria-label={t('pos.customer')}
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                  >
                    <option value="">{t('pos.walkIn')}</option>
                    {(customersQuery.data ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Income Code selector in Cart & Checkout */}
                <div className="space-y-2 pt-1">
                  <Select
                    label={t('pos.incomeCode')}
                    value={incomeCode}
                    onChange={(e) => {
                      const next = e.target.value
                      setIncomeCode(next)
                      if (next === '0008') {
                        handleSaleTypeSwitch('wholesale')
                      }
                      if (next !== '0001') {
                        setPackagePriceText('')
                      }
                    }}
                  >
                    <option value="">{t('pos.incomeCodeAuto')}</option>
                    {(incomeCodesQuery.data ?? [])
                      .filter((c) => c.is_active)
                      .map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} · {localName(c.name, c.name_km, lang)}
                        </option>
                      ))}
                  </Select>

                  {isCctvPackage && (
                    <div className="rounded-lg border border-teal-700/25 bg-teal-50/70 p-3">
                      <Input
                        label={`${t('pos.enterCctvPrice')} (${currency})`}
                        inputMode={currency === 'KHR' ? 'numeric' : 'decimal'}
                        placeholder={currency === 'KHR' ? '0' : '0.00'}
                        value={packagePriceText}
                        onChange={(e) => setPackagePriceText(e.target.value)}
                      />
                      <p className="mt-1 text-xs text-teal-800">{t('pos.cctvPackageHint')}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Cart items */}
              {cart.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">{t('pos.emptyCart')}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {cart.map((l) => {
                    const maxQty =
                      l.item.item_type === 'product' ? Math.max(1, l.item.stock) : 10000
                    return (
                      <li key={l.item.id} className="space-y-2 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">
                              {localName(l.item.name, l.item.name_km, lang)}
                            </div>
                            {!isCctvPackage && (
                              <div className="text-xs text-slate-500">
                                {formatMoney(l.unitPrice, currency, lang)} × {l.quantity} ={' '}
                                <span className="font-semibold text-slate-800">
                                  {formatMoney(l.quantity * l.unitPrice, currency, lang)}
                                </span>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(l.item.id)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label={t('purchases.removeLine')}
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center rounded-md border border-slate-300">
                            <button
                              type="button"
                              onClick={() =>
                                updateLine(l.item.id, { quantity: Math.max(1, l.quantity - 1) })
                              }
                              className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                              aria-label="-"
                            >
                              <Minus className="size-3.5" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={maxQty}
                              value={l.quantity}
                              onChange={(e) =>
                                updateLine(l.item.id, {
                                  quantity: Math.min(maxQty, Math.max(1, Number(e.target.value) || 1)),
                                })
                              }
                              className="w-14 border-x border-slate-300 py-1 text-center text-sm focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateLine(l.item.id, {
                                  quantity: Math.min(maxQty, l.quantity + 1),
                                })
                              }
                              className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                              aria-label="+"
                            >
                              <Plus className="size-3.5" />
                            </button>
                          </div>

                          {(isManagerUp || l.item.item_type === 'service') && !isCctvPackage && (
                            <div className="flex items-center gap-1.5">
                              {l.item.item_type === 'service' && (
                                <span className="text-xs font-medium text-[#0f766e]">
                                  {t('pos.serviceFee')}
                                </span>
                              )}
                              <input
                                type="number"
                                step={currency === 'KHR' ? '100' : '0.01'}
                                min={0}
                                value={l.unitPrice}
                                onChange={(e) =>
                                  updateLine(l.item.id, {
                                    unitPrice: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-28 rounded-md border border-[#d6d1c4] bg-[#fcfbf8] px-2 py-1 text-sm focus:border-[#0f766e] focus:outline-none"
                                title={
                                  l.item.item_type === 'service'
                                    ? t('pos.serviceFee')
                                    : t('pos.unitPrice')
                                }
                              />
                            </div>
                          )}
                          {l.item.track_serial && (
                            <Button
                              size="sm"
                              variant={l.serials.length === l.quantity ? 'secondary' : 'primary'}
                              onClick={() => setSerialModalLine(l)}
                            >
                              {t('pos.serialsCount', {
                                picked: l.serials.length,
                                needed: l.quantity,
                              })}
                            </Button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}

              {/* Totals & Discount */}
              <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">{t('purchases.subtotal')}</span>
                  <span>{formatMoney(subtotal, currency, lang)}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-600">{t('purchases.discount')}</span>
                  <input
                    type="text"
                    inputMode={currency === 'KHR' ? 'numeric' : 'decimal'}
                    placeholder="0"
                    value={discountText}
                    onChange={(e) => setDiscountText(e.target.value)}
                    className="w-28 rounded-md border border-slate-300 px-2 py-1 text-right text-sm"
                  />
                </div>
                <div className="flex justify-between text-base font-bold">
                  <span>{t('purchases.total')}</span>
                  <span className="text-[#0f766e]">{formatMoney(total, currency, lang)}</span>
                </div>
              </div>

              {/* Payments */}
              <div className="mt-4 space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {t('purchases.payments')}
                  </span>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={fillExactTotal} disabled={total <= 0}>
                      {t('pos.exactCash')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setPayments((prev) => [
                          ...prev,
                          { id: crypto.randomUUID(), method: 'cash', currency, amount: '' },
                        ])
                      }
                    >
                      <Plus className="size-3.5" />
                      {t('pos.splitPay')}
                    </Button>
                  </div>
                </div>

                {payments.map((p) => (
                  <div key={p.id} className="flex items-center gap-1.5">
                    <select
                      value={p.method}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((x) =>
                            x.id === p.id ? { ...x, method: e.target.value as PaymentMethod } : x,
                          ),
                        )
                      }
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                    >
                      <option value="cash">{t('purchases.methods.cash')}</option>
                      <option value="bank">{t('purchases.methods.bank')}</option>
                      <option value="other">{t('purchases.methods.other')}</option>
                    </select>
                    <select
                      value={p.currency}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((x) =>
                            x.id === p.id ? { ...x, currency: e.target.value as Currency } : x,
                          ),
                        )
                      }
                      className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                    >
                      <option value="USD">USD</option>
                      <option value="KHR">KHR</option>
                    </select>
                    <input
                      type="text"
                      inputMode={p.currency === 'KHR' ? 'numeric' : 'decimal'}
                      placeholder="0"
                      value={p.amount}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((x) => (x.id === p.id ? { ...x, amount: e.target.value } : x)),
                        )
                      }
                      className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-right text-sm"
                    />
                    {payments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPayments((prev) => prev.filter((x) => x.id !== p.id))}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                ))}

                <div className="space-y-1 pt-1 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">{t('purchases.paid')}</span>
                    <span>{formatMoney(paidInInvoiceCurrency, currency, lang)}</span>
                  </div>
                  {balance > 0 && (
                    <div className="flex justify-between text-amber-700">
                      <span>{t('purchases.balance')}</span>
                      <span className="font-semibold">{formatMoney(balance, currency, lang)}</span>
                    </div>
                  )}
                  {overpaidInv > 0 && (
                    <div className="flex items-center justify-between text-[#0f766e]">
                      <span>{t('pos.change')}</span>
                      <div className="flex items-center gap-2">
                        <select
                          value={changeCurrency}
                          onChange={(e) => setChangeCurrency(e.target.value as Currency)}
                          className="rounded border border-slate-300 px-1.5 py-0.5 text-xs text-slate-800"
                        >
                          <option value="USD">USD</option>
                          <option value="KHR">KHR</option>
                        </select>
                        <span className="font-semibold">
                          {formatMoney(estimatedChange, changeCurrency, lang)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3">
                <Textarea
                  label={t('stock.note')}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  maxLength={500}
                />
              </div>

              {error && <p className="mt-3 text-sm text-red-700">{t(error)}</p>}

              <Button
                className="mt-4 w-full py-2.5 text-base"
                disabled={!online || createSale.isPending || cart.length === 0}
                onClick={submitSale}
              >
                {createSale.isPending ? t('common.saving') : t('pos.completeSale')}
              </Button>
            </Card>
          </div>
        </div>
      </div>

      <SerialSelectModal
        productId={serialModalLine?.item.id ?? null}
        productName={
          serialModalLine
            ? localName(serialModalLine.item.name, serialModalLine.item.name_km, lang)
            : ''
        }
        quantity={serialModalLine?.quantity ?? 0}
        selected={serialModalLine?.serials ?? []}
        onSave={(serials) => {
          if (serialModalLine) updateLine(serialModalLine.item.id, { serials })
        }}
        onClose={() => setSerialModalLine(null)}
      />

      <SaleReceiptModal result={receipt} onNewSale={resetSale} />
    </div>
  )
}
