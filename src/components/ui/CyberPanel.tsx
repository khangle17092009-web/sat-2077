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
  glass?: boolean;
  focusSurface?: boolean;
  noPadding?: boolean;
}

const ACCENT_BORDER: Record<Accent, string> = {
  cyan: 'border-[#00F0FF]/25',
  yellow: 'border-[#FCEE09]/25',
  crimson: 'border-[#FF003C]/28',
  magenta: 'border-[#FF2A85]/28',
  green: 'border-[#00FF9F]/25',
  neutral: 'border-white/12',
};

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

const ACCENT_SHEEN: Record<Accent, string> = {
  cyan: 'via-[#00F0FF]/45',
  yellow: 'via-[#FCEE09]/45',
  crimson: 'via-[#FF003C]/45',
  magenta: 'via-[#FF2A85]/50',
  green: 'via-[#00FF9F]/45',
  neutral: 'via-white/30',
};

export function CyberPanel({
  children,
  accent = 'cyan',
  label,
  title,
  subtitle,
  rightSlot,
  className = '',
  glass = true,
  focusSurface = false,
  noPadding = false,
}: CyberPanelProps) {
  const headingText = title ?? label;

  const surfaceClass = focusSurface
    ? 'spatial-glass-focus'
    : glass
    ? 'spatial-glass'
    : 'bg-[#0A0C16]/95 border border-white/12 shadow-[0_18px_40px_rgba(0,0,0,0.45)]';

  return (
    <section
      className={`relative flex flex-col overflow-hidden rounded-2xl ${surfaceClass} ${ACCENT_BORDER[accent]} ${className}`}
    >
      {/* Crisp top-edge VisionOS specular highlight sheen */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent ${ACCENT_SHEEN[accent]} to-transparent`}
      />

      {(headingText || subtitle || rightSlot) && (
        <header className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5 sm:flex-nowrap sm:gap-3">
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
