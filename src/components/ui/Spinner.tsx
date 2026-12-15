import { cn } from '@/lib/cn'

export function Spinner({ fullPage = false }: { fullPage?: boolean }) {
  const ring = (
    <span
      role="status"
      aria-label="Loading"
      className="inline-block size-8 animate-spin rounded-full border-4 border-blue-700 border-t-transparent"
    />
  )
  if (!fullPage) return ring
  return <div className={cn('flex h-full min-h-screen items-center justify-center')}>{ring}</div>
}
