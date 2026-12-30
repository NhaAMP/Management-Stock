/** Maps a database/network error to a translation key. Never shows raw SQL errors. */
export function errorKey(err: unknown): string {
  const e = err as { code?: string; message?: string } | null
  const msg = e?.message ?? ''

  if (msg.includes('products_sku_unique')) return 'errors.skuExists'
  if (msg.includes('products_barcode_unique')) return 'errors.barcodeExists'
  if (msg.includes('categories_name_unique') || msg.includes('brands_name_unique'))
    return 'errors.nameExists'
  if (msg.includes('TRACK_SERIAL_LOCKED')) return 'errors.serialLocked'

  // Stock functions
  if (msg.includes('INSUFFICIENT_STOCK')) return 'errors.insufficientStock'
  if (msg.includes('DUPLICATE_SERIAL_INPUT')) return 'stock.serialsDuplicate'
  if (msg.includes('SERIAL_COUNT_MISMATCH')) return 'errors.serialCountMismatch'
  if (msg.includes('serial_unique_per_product')) return 'errors.serialExists'
  if (msg.includes('SERIAL_NOT_AVAILABLE')) return 'errors.serialNotAvailable'
  if (msg.includes('OPENING_NOT_ALLOWED')) return 'errors.openingNotAllowed'
  if (msg.includes('INVALID_REASON')) return 'errors.invalidReason'
  if (msg.includes('PRODUCT_INACTIVE')) return 'errors.productInactive'
  if (msg.includes('NO_PERMISSION')) return 'errors.noPermission'

  // Purchases
  if (msg.includes('DUPLICATE_PRODUCT')) return 'errors.duplicateProduct'
  if (msg.includes('INVALID_AMOUNT')) return 'errors.invalidAmount'
  if (msg.includes('INVALID_DATE')) return 'errors.invalidDate'
  if (msg.includes('EXCHANGE_RATE_MISSING')) return 'errors.rateMissing'
  if (msg.includes('SUPPLIER_INVALID')) return 'errors.supplierInvalid'
  if (msg.includes('OVERPAYMENT')) return 'errors.overpayment'
  if (msg.includes('SERIAL_TOO_LONG')) return 'stock.serialTooLong'
  if (msg.includes('SERIAL_NOT_ALLOWED')) return 'errors.serialNotAllowed'

  // Services and customers
  if (msg.includes('customers_phone_key_unique')) return 'errors.phoneExists'
  if (msg.includes('SERVICE_NO_STOCK')) return 'errors.serviceNoStock'
  if (msg.includes('ITEM_TYPE_LOCKED')) return 'errors.itemTypeLocked'

  // Sales
  if (msg.includes('INCOME_CODE_MISSING')) return 'errors.incomeCodeMissing'
  if (msg.includes('PRICE_NOT_ALLOWED')) return 'errors.priceNotAllowed'
  if (msg.includes('DISCOUNT_NOT_ALLOWED')) return 'errors.discountNotAllowed'
  if (msg.includes('DISCOUNT_LIMIT')) return 'errors.discountLimit'
  if (msg.includes('CUSTOMER_REQUIRED_FOR_CREDIT')) return 'errors.customerRequiredForCredit'
  if (msg.includes('PAYMENT_NOT_NEEDED')) return 'errors.paymentNotNeeded'
  if (msg.includes('CUSTOMER_INVALID')) return 'errors.customerInvalid'
  if (msg.includes('PRODUCT_NOT_FOUND')) return 'errors.productNotFound'
  if (msg.includes('INVALID_QUANTITY')) return 'errors.invalidQuantity'
  if (msg.includes('NOTE_TOO_LONG')) return 'products.tooLong'

  // Cashbook & Approvals
  if (msg.includes('CODE_NOT_MANUAL')) return 'errors.codeNotManual'
  if (msg.includes('INVALID_CODE')) return 'errors.invalidCode'
  if (msg.includes('VOID_REASON_REQUIRED')) return 'cashbook.voidReasonRequired'
  if (msg.includes('SELF_APPROVAL_NOT_ALLOWED')) return 'errors.selfApprovalNotAllowed'
  if (msg.includes('ADMIN_APPROVAL_REQUIRED')) return 'errors.adminApprovalRequired'
  if (msg.includes('ALREADY_VOID')) return 'errors.alreadyVoid'
  if (msg.includes('ALREADY_APPROVED')) return 'errors.alreadyApproved'
  if (msg.includes('ALREADY_PROCESSED')) return 'errors.alreadyProcessed'
  if (msg.includes('SALE_LINKED')) return 'errors.saleLinked'
  if (msg.includes('SHIFT_ALREADY_OPEN')) return 'errors.shiftAlreadyOpen'
  if (msg.includes('NO_OPEN_SHIFT')) return 'errors.noOpenShift'
  if (msg.includes('LAST_ADMIN')) return 'errors.lastAdmin'

  // Safe delete (unused only)
  if (msg.includes('PRODUCT_IN_USE_SALES')) return 'errors.productInUseSales'
  if (msg.includes('PRODUCT_IN_USE_PURCHASES')) return 'errors.productInUsePurchases'
  if (msg.includes('PRODUCT_IN_USE_MOVEMENTS')) return 'errors.productInUseMovements'
  if (msg.includes('PRODUCT_IN_USE_SERIALS')) return 'errors.productInUseSerials'
  if (msg.includes('PRODUCT_IN_USE_STOCK_OUT')) return 'errors.productInUseStockOut'
  if (msg.includes('CORE_CODE_PROTECTED')) return 'errors.coreCodeProtected'
  if (msg.includes('CODE_IN_USE_SALES')) return 'errors.codeInUseSales'
  if (msg.includes('CODE_IN_USE_CASHBOOK')) return 'errors.codeInUseCashbook'
  if (msg.includes('CODE_IN_USE_CATEGORIES')) return 'errors.codeInUseCategories'

  // System Reset & Backups
  if (msg.includes('BACKUP_CORRUPTED')) return 'errors.backupCorrupted'
  if (msg.includes('CONFIRMATION_REQUIRED')) return 'errors.confirmationRequired'
  if (msg.includes('NOT_FOUND')) return 'errors.notFound'

  if (e?.code === 'PGRST202') return 'errors.migrationRequired'
  if (e?.code === '42501') return 'errors.noPermission'
  if (e?.code === '23503') return 'errors.inUse'
  if (e?.code === '23505') return 'errors.duplicate'
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'errors.offline'
  return 'errors.generic'
}

export function emptyToNull(value: string | undefined | null): string | null {
  const v = (value ?? '').trim()
  return v === '' ? null : v
}
