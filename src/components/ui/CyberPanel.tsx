import React from 'react';

type Accent = 'cyan' | 'yellow' | 'crimson' | 'green' | 'magenta' | 'neutral';

export interface CyberPanelProps {
  children: React.ReactNode;
  accent?: Accent;
  label?: string;
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  className?: string;
  /** @deprecated kept for compatibility; panels now use the billboard reading frame by default. */
  glass?: boolean;
  focusSurface?: boolean;
  noPadding?: boolean;
  variant?: 'reading' | 'glass';
}

const ACCENT_TAG: Record<Accent, string> = {
  cyan: 'text-[#00F0FF]',
  yellow: 'text-[#FCEE09]',
  crimson: 'text-[#FF5E84]',
  magenta: 'text-[#FF5FA3]',
  green: 'text-[#00FF9F]',
  neutral: 'text-[#CBD5E1]',
};

const ACCENT_LINE: Record<Accent, string> = {
  cyan: 'bg-[#00F0FF]',
  yellow: 'bg-[#FCEE09]',
  crimson: 'bg-[#FF003C]',
  magenta: 'bg-[#FF2A85]',
  green: 'bg-[#00FF9F]',
  neutral: 'bg-white/40',
};

export function CyberPanel({
  children,
  accent = 'cyan',
  label,
  title,
  subtitle,
  rightSlot,
  className = '',
  focusSurface = false,
  noPadding = false,
  variant = 'reading',
}: CyberPanelProps) {
  const headingText = title ?? label;
  const surfaceClass = variant === 'glass' && !focusSurface ? 'spatial-glass' : 'bb-frame';

  return (
    <section
      className={`relative flex flex-col overflow-hidden ${surfaceClass} ${className}`}
    >
      {(headingText || subtitle || rightSlot) && (
        <header className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[#FCEE09]/20 bg-[#0a0510]/70 px-4 py-2.5 sm:flex-nowrap sm:gap-3">
          <span
            aria-hidden="true"
            className={`absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full ${ACCENT_LINE[accent]}`}
          />
          <div className="min-w-0 pl-1">
            {headingText && (
              <div
                className={`hud-label truncate text-[11px] font-bold tracking-widest ${ACCENT_TAG[accent]}`}
              >
                {headingText}
              </div>
            )}
            {subtitle && (
              <div className="mt-0.5 truncate text-xs text-[#CBD5E1]">{subtitle}</div>
            )}
          </div>
          {rightSlot && <div className="flex max-w-full flex-wrap shrink-0 items-center gap-2">{rightSlot}</div>}
        </header>
      )}

      <div className={`flex flex-1 flex-col ${noPadding ? 'p-0' : ''}`}>{children}</div>
    </section>
  );
}
