export const SPRING_UI = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

export const SPRING_GENTLE = {
  type: 'spring' as const,
  stiffness: 300,
  damping: 30,
  mass: 0.9,
};

export const SPRING_BOUNCE = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 24,
};

export const TAP_SCALE = { scale: 0.97 };
