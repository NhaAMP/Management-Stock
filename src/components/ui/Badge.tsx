import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

type Tone = 'green' | 'red' | 'amber' | 'slate' | 'blue'

const tones: Record<Tone, string> = {
  green: 'bg-emerald-50/90 text-emerald-800 ring-1 ring-inset ring-emerald-700/15',
  red: 'bg-rose-50/90 text-rose-800 ring-1 ring-inset ring-rose-700/15',
  amber: 'bg-amber-50/90 text-amber-800 ring-1 ring-inset ring-amber-700/15',
  slate: 'bg-[#ebe8df] text-[#374151]',
  blue: 'bg-teal-50/90 text-teal-800 ring-1 ring-inset ring-teal-700/15',
}

export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
        tones[tone],
      )}
    >
      {children}
    </span>
  )
}
