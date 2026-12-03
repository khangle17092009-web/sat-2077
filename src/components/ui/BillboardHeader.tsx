import React from 'react';

export interface BillboardHeaderProps {
  kicker: string;
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  sticker?: string;
  serial?: string;
  className?: string;
}

export function BillboardHeader({
  kicker,
  title,
  subtitle,
  rightSlot,
  sticker,
  serial = 'SAT://2077 // NIGHT CITY',
  className = '',
}: BillboardHeaderProps) {
  return (
    <section className={`bb-slab px-4 py-4 sm:px-6 sm:py-5 ${className}`}>
      {sticker && <span className="bb-sticker">{sticker}</span>}

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="bb-kicker text-[#0a0510]/70">{kicker}</div>
          <h1 className="bb-display mt-1.5 break-words text-2xl text-[#0a0510] sm:text-3xl lg:text-4xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 max-w-prose text-sm font-medium text-[#0a0510]/70">
              {subtitle}
            </p>
          )}
        </div>

        <div className="hidden shrink-0 text-right font-mono text-[9px] font-bold tracking-[0.2em] text-[#0a0510]/45 md:block">
          {serial}
        </div>
      </div>

      {rightSlot && (
        <div className="mt-4 flex w-full flex-wrap items-center gap-2 rounded-[3px] border border-black/25 bg-[#0a0510]/95 p-2 sm:inline-flex sm:w-auto">
          {rightSlot}
        </div>
      )}
    </section>
  );
}
