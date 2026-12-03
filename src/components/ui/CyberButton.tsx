import React from 'react';
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion';
import { sfx } from '../../lib/sfx';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';

type Variant = 'primary' | 'cyan' | 'crimson' | 'green' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

export interface CyberButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: Variant;
  size?: Size;
  children: React.ReactNode;
  silent?: boolean;
}

const VARIANT_WRAP_GLOW: Record<Variant, string> = {
  primary: 'neon-glow-yellow',
  cyan: 'neon-glow-cyan',
  crimson: 'neon-glow-crimson',
  green: 'neon-glow-green',
  ghost: '',
};

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    'bg-[#FCEE09] text-[#0A0510] border-2 border-[#0A0510] hover:bg-[#FFF34A] font-extrabold shadow-[4px_4px_0_rgba(255,42,133,0.9)] hover:shadow-[2px_2px_0_rgba(255,42,133,0.9)] rounded-[4px]',
  cyan:
    'bg-[#00F0FF]/14 text-[#00F0FF] border border-[#00F0FF]/60 hover:bg-[#00F0FF]/24 hover:border-[#00F0FF] shadow-[3px_3px_0_rgba(0,240,255,0.18),inset_0_1px_0_rgba(255,255,255,0.18)]',
  crimson:
    'bg-[#FF003C]/18 text-[#FF6B8B] border border-[#FF003C]/65 hover:bg-[#FF003C]/30 hover:text-white shadow-[3px_3px_0_rgba(255,0,60,0.2),inset_0_1px_0_rgba(255,255,255,0.15)]',
  green:
    'bg-[#00FF9F]/15 text-[#00FF9F] border border-[#00FF9F]/60 hover:bg-[#00FF9F]/26 shadow-[3px_3px_0_rgba(0,255,159,0.18),inset_0_1px_0_rgba(255,255,255,0.18)]',
  ghost:
    'bg-white/[0.06] text-[#E2E8F0] border border-white/18 hover:border-[#00F0FF]/60 hover:bg-white/[0.1] hover:text-white shadow-[3px_3px_0_rgba(255,255,255,0.08),inset_0_1px_0_rgba(255,255,255,0.14)]',
};

const SIZE_CLASSES: Record<Size, string> = {
  sm: 'px-3 py-1.5 text-xs min-h-[44px]',
  md: 'px-4 py-2.5 text-xs sm:text-sm min-h-[44px]',
  lg: 'px-5 py-3 text-sm min-h-[48px]',
};

export function CyberButton({
  variant = 'cyan',
  size = 'md',
  className = '',
  children,
  onClick,
  silent = false,
  disabled,
  ...rest
}: CyberButtonProps) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.button
      whileTap={disabled || prefersReduced ? undefined : TAP_SCALE}
      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
      disabled={disabled}
      onClick={(e) => {
        if (!silent && !disabled) sfx.click();
        onClick?.(e);
      }}
      className={`cyber-chromatic touch-manipulation hud-label inline-flex select-none items-center justify-center gap-2 rounded-md font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:pointer-events-none disabled:opacity-45 cursor-pointer ${VARIANT_WRAP_GLOW[variant]} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
