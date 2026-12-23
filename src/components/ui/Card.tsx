import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode
}

export function Card({ title, className, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[#e6e2d8] bg-[#fcfbf8] shadow-sm print:border-slate-300 print:bg-white print:text-black print:shadow-none',
        className,
      )}
      {...props}
    >
      {title && (
        <div className="border-b border-[#edeae2] px-4 py-3 text-sm font-semibold text-[#1f2937] print:border-slate-200 print:text-black">
          {title}
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">{children}</div>
    </div>
  )
}
