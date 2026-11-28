import { useEffect, useRef, useState } from 'react';
import type { BackdropMode } from '../../types/sat';

export interface NightCityBackdropProps {
  fxEnabled: boolean;
  focusMode: boolean;
  intenseFocus?: boolean;
  wallpaperMode: BackdropMode;
  wallpaperSrc?: string | null;
  onWallpaperError?: () => void;
}

interface Building {
  x: number;
  w: number;
  h: number;
  layer: 0 | 1 | 2; // 0 = far, 1 = mid, 2 = near
  roofType: 'flat' | 'stepped' | 'sloped' | 'spire';
  spireH: number;
  beaconOffset: number;
  windows: Array<{
    rx: number;
    ry: number;
    w: number;
    h: number;
    color: string;
    alpha: number;
    twinklePhase: number;
    twinkleSpeed: number;
  }>;
  strip?: {
    xOffset: number;
    color: string;
    hFrac: number;
  };
}

interface HologramSign {
  x: number;
  y: number;
  w: number;
  h: number;
  layer: 1 | 2;
  color: string;
  accent: string;
  phase: number;
  variant: 0 | 1 | 2;
}

interface FlyingAv {
  x: number;
  y: number;
  speed: number;
  dir: 1 | -1;
  len: number;
  color: string;
  tailColor: string;
  layer: 0 | 1;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  color: string;
}

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
}

interface CityScene {
  width: number;
  height: number;
  stars: Star[];
  buildings: Building[][];
  holograms: HologramSign[];
  avs: FlyingAv[];
  rain: RainDrop[];
}

function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WINDOW_COLORS = ['#FCEE09', '#00F0FF', '#FF2A85', '#E2E8F0', '#94A3B8'];
const HOLO_COLORS = ['#FF2A85', '#00F0FF', '#FCEE09'];
const LAYER_PARALLAX = [0.18, 0.42, 0.78] as const;

function buildCityScene(width: number, height: number): CityScene {
  const rng = createRng(207701);
  const stars: Star[] = [];
  const starCount = Math.min(75, Math.max(28, Math.floor((width * height) / 28000)));
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: rng() * width,
      y: rng() * height * 0.48,
      r: 0.6 + rng() * 1.1,
      alpha: 0.18 + rng() * 0.45,
      phase: rng() * Math.PI * 2,
    });
  }

  const buildings: Building[][] = [[], [], []];
  const holograms: HologramSign[] = [];

  const layerConfigs: Array<{
    layer: 0 | 1 | 2;
    minW: number;
    maxW: number;
    minH: number;
    maxH: number;
    gapMax: number;
    winDensity: number;
  }> = [
    { layer: 0, minW: 54, maxW: 118, minH: 0.34, maxH: 0.74, gapMax: 12, winDensity: 0.28 },
    { layer: 1, minW: 66, maxW: 142, minH: 0.24, maxH: 0.58, gapMax: 22, winDensity: 0.38 },
    { layer: 2, minW: 78, maxW: 168, minH: 0.14, maxH: 0.42, gapMax: 48, winDensity: 0.44 },
  ];

  for (const cfg of layerConfigs) {
    let cursor = -42;
    while (cursor < width + 56) {
      const w = Math.round(cfg.minW + rng() * (cfg.maxW - cfg.minW));
      const hFrac = cfg.minH + rng() * (cfg.maxH - cfg.minH);
      const h = Math.round(height * hFrac);
      const roofRoll = rng();
      const roofType: Building['roofType'] =
        roofRoll < 0.32 ? 'stepped' : roofRoll < 0.56 ? 'sloped' : roofRoll < 0.78 ? 'spire' : 'flat';
      const spireH = roofType === 'spire' ? Math.round(24 + rng() * 52) : 0;

      const windows: Building['windows'] = [];
      const padX = 8;
      const padY = 14;
      const cellW = cfg.layer === 0 ? 7 : cfg.layer === 1 ? 9 : 11;
      const cellH = cfg.layer === 0 ? 8 : cfg.layer === 1 ? 11 : 14;
      const cols = Math.max(2, Math.floor((w - padX * 2) / cellW));
      const rows = Math.max(3, Math.floor((h - padY * 2) / cellH));

      for (let r = 0; r < rows; r++) {
        // Occasional dark mechanical floor
        if (rng() < 0.14) continue;
        const rowLitBias = 0.4 + rng() * 0.6;
        for (let c = 0; c < cols; c++) {
          if (rng() > cfg.winDensity * rowLitBias) continue;
          const colorRoll = rng();
          const color =
            colorRoll < 0.32
              ? WINDOW_COLORS[0]
              : colorRoll < 0.62
              ? WINDOW_COLORS[1]
              : colorRoll < 0.78
              ? WINDOW_COLORS[2]
              : colorRoll < 0.92
              ? WINDOW_COLORS[3]
              : WINDOW_COLORS[4];
          windows.push({
            rx: padX + c * cellW,
            ry: padY + r * cellH,
            w: cfg.layer === 0 ? 3 : cfg.layer === 1 ? 4 : 5,
            h: cfg.layer === 0 ? 4 : cfg.layer === 1 ? 5 : 6,
            color,
            alpha: (cfg.layer === 0 ? 0.34 : cfg.layer === 1 ? 0.55 : 0.72) * (0.55 + rng() * 0.45),
            twinklePhase: rng() * Math.PI * 2,
            twinkleSpeed: 0.4 + rng() * 1.1,
          });
        }
      }

      const hasStrip = cfg.layer >= 1 && rng() < 0.48;
      const strip = hasStrip
        ? {
            xOffset: rng() < 0.5 ? 4 : w - 7,
            color: HOLO_COLORS[Math.floor(rng() * HOLO_COLORS.length)],
            hFrac: 0.35 + rng() * 0.52,
          }
        : undefined;

      const building: Building = {
        x: cursor,
        w,
        h,
        layer: cfg.layer,
        roofType,
        spireH,
        beaconOffset: rng() * Math.PI * 2,
        windows,
        strip,
      };
      buildings[cfg.layer].push(building);

      // Attach Hologram Billboards to mid & near towers
      if (cfg.layer !== 0 && w >= 72 && rng() < (cfg.layer === 1 ? 0.38 : 0.45)) {
        const hw = Math.min(w - 10, Math.round(46 + rng() * 54));
        const hh = Math.round(22 + rng() * 24);
        const hx = cursor + Math.round((w - hw) * rng());
        const hy = height - h + Math.round(14 + rng() * Math.max(18, h * 0.34));
        const color = HOLO_COLORS[Math.floor(rng() * HOLO_COLORS.length)];
        const accent = color === '#FF2A85' ? '#00F0FF' : color === '#00F0FF' ? '#FCEE09' : '#FF2A85';
        holograms.push({
          x: hx,
          y: hy,
          w: hw,
          h: hh,
          layer: cfg.layer,
          color,
          accent,
          phase: rng() * Math.PI * 2,
          variant: Math.floor(rng() * 3) as 0 | 1 | 2,
        });
      }

      cursor += w + Math.round(rng() * cfg.gapMax) - 6;
    }
  }

  // Flying AV traffic lanes
  const avCount = Math.min(12, Math.max(6, Math.floor(width / 145)));
  const avs: FlyingAv[] = [];
  for (let i = 0; i < avCount; i++) {
    const dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
    const layer: 0 | 1 = rng() < 0.45 ? 0 : 1;
    const isCyanLead = rng() < 0.55;
    avs.push({
      x: rng() * width,
      y: height * (0.14 + rng() * 0.48),
      speed: (layer === 0 ? 34 : 62) + rng() * 48,
      dir,
      len: (layer === 0 ? 22 : 38) + rng() * 26,
      color: isCyanLead ? '#00F0FF' : '#FCEE09',
      tailColor: isCyanLead ? '#FF2A85' : '#FF003C',
      layer,
    });
  }

  // Neon rain streaks
  const rainCount = Math.min(175, Math.max(80, Math.floor(width / 9)));
  const rain: RainDrop[] = [];
  for (let i = 0; i < rainCount; i++) {
    rain.push({
      x: rng() * (width + 180) - 90,
      y: rng() * height,
      len: 14 + rng() * 26,
      speed: 520 + rng() * 440,
      alpha: 0.08 + rng() * 0.22,
      color: rng() < 0.68 ? '#00F0FF' : '#FF2A85',
    });
  }

  return { width, height, stars, buildings, holograms, avs, rain };
}

function drawCityFrame(
  ctx: CanvasRenderingContext2D,
  scene: CityScene,
  timeSec: number,
  px: number,
  py: number,
  drawRain: boolean,
  dt: number
) {
  const { width, height, stars, buildings, holograms, avs, rain } = scene;

  // 1. Deep Night City sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, '#03040A');
  skyGrad.addColorStop(0.45, '#070B19');
  skyGrad.addColorStop(0.78, '#120A24');
  skyGrad.addColorStop(1, '#1A0B24');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Horizon Neon Atmosphere Glows (Magenta, Cyan, Electric Yellow)
  const fogMagenta = ctx.createRadialGradient(
    width * 0.24 + px * 0.08,
    height * 0.78,
    10,
    width * 0.24 + px * 0.08,
    height * 0.78,
    Math.max(width, height) * 0.56
  );
  fogMagenta.addColorStop(0, 'rgba(255, 42, 133, 0.28)');
  fogMagenta.addColorStop(0.45, 'rgba(255, 42, 133, 0.09)');
  fogMagenta.addColorStop(1, 'rgba(255, 42, 133, 0)');
  ctx.fillStyle = fogMagenta;
  ctx.fillRect(0, 0, width, height);

  const fogCyan = ctx.createRadialGradient(
    width * 0.78 + px * 0.08,
    height * 0.72,
    10,
    width * 0.78 + px * 0.08,
    height * 0.72,
    Math.max(width, height) * 0.54
  );
  fogCyan.addColorStop(0, 'rgba(0, 240, 255, 0.24)');
  fogCyan.addColorStop(0.45, 'rgba(0, 240, 255, 0.08)');
  fogCyan.addColorStop(1, 'rgba(0, 240, 255, 0)');
  ctx.fillStyle = fogCyan;
  ctx.fillRect(0, 0, width, height);

  const fogYellow = ctx.createRadialGradient(
    width * 0.52,
    height * 0.92,
    10,
    width * 0.52,
    height * 0.92,
    Math.max(width, height) * 0.36
  );
  fogYellow.addColorStop(0, 'rgba(252, 238, 9, 0.14)');
  fogYellow.addColorStop(1, 'rgba(252, 238, 9, 0)');
  ctx.fillStyle = fogYellow;
  ctx.fillRect(0, 0, width, height);

  // 3. Subtle upper-sky stars
  for (const s of stars) {
    const twinkle = 0.75 + 0.25 * Math.sin(timeSec * 1.1 + s.phase);
    ctx.fillStyle = `rgba(226, 232, 240, ${(s.alpha * twinkle).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(s.x + px * 0.05, s.y + py * 0.05, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Layered Megabuildings (far -> mid -> near) + Holograms + AVs
  const layerBodyFill = ['#0A0F22', '#070A16', '#04060E'];
  const layerRimStroke = ['rgba(0, 240, 255, 0.10)', 'rgba(255, 42, 133, 0.16)', 'rgba(0, 240, 255, 0.22)'];

  for (let layerIdx = 0; layerIdx < 3; layerIdx++) {
    const ox = px * LAYER_PARALLAX[layerIdx];
    const oy = py * LAYER_PARALLAX[layerIdx] * 0.6;

    // Draw AVs behind mid/near layers
    if (layerIdx === 1 || layerIdx === 2) {
      const avLayer = layerIdx === 1 ? 0 : 1;
      for (const av of avs) {
        if (av.layer !== avLayer) continue;
        if (drawRain && dt > 0) {
          av.x += av.speed * av.dir * dt;
          if (av.dir === 1 && av.x - av.len > width + 60) av.x = -60;
          if (av.dir === -1 && av.x + av.len < -60) av.x = width + 60;
        }
        const ax = av.x + ox * 0.7;
        const ay = av.y + oy * 0.7;
        const tailX = ax - av.dir * av.len;

        const grad = ctx.createLinearGradient(tailX, ay, ax, ay);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.55, av.tailColor);
        grad.addColorStop(1, av.color);

        ctx.strokeStyle = grad;
        ctx.lineWidth = av.layer === 0 ? 1.5 : 2.2;
        ctx.beginPath();
        ctx.moveTo(tailX, ay);
        ctx.lineTo(ax, ay);
        ctx.stroke();

        // Twin glowing AV beacon
        ctx.fillStyle = av.color;
        ctx.beginPath();
        ctx.arc(ax, ay, av.layer === 0 ? 1.6 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const b of buildings[layerIdx]) {
      const bx = b.x + ox;
      const by = height - b.h + oy + 20;

      // Building silhouette
      ctx.fillStyle = layerBodyFill[layerIdx];
      ctx.beginPath();
      if (b.roofType === 'sloped') {
        ctx.moveTo(bx, by + 18);
        ctx.lineTo(bx + b.w, by);
        ctx.lineTo(bx + b.w, height + 30);
        ctx.lineTo(bx, height + 30);
      } else if (b.roofType === 'stepped') {
        const inset = Math.round(b.w * 0.18);
        ctx.moveTo(bx + inset, by);
        ctx.lineTo(bx + b.w - inset, by);
        ctx.lineTo(bx + b.w - inset, by + 14);
        ctx.lineTo(bx + b.w, by + 14);
        ctx.lineTo(bx + b.w, height + 30);
        ctx.lineTo(bx, height + 30);
        ctx.lineTo(bx, by + 14);
        ctx.lineTo(bx + inset, by + 14);
      } else {
        ctx.rect(bx, by, b.w, b.h + 30);
      }
      ctx.closePath();
      ctx.fill();

      // Subtle rim edge catching neon fog
      ctx.strokeStyle = layerRimStroke[layerIdx];
      ctx.lineWidth = 1;
      ctx.stroke();

      // Spire + aircraft warning light
      if (b.roofType === 'spire') {
        const sx = bx + b.w * 0.5;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, by);
        ctx.lineTo(sx, by - b.spireH);
        ctx.stroke();

        const blink = 0.45 + 0.55 * Math.sin(timeSec * 2.4 + b.beaconOffset);
        ctx.fillStyle = `rgba(255, 42, 133, ${blink.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, by - b.spireH, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vertical neon architectural strip
      if (b.strip) {
        ctx.fillStyle = b.strip.color;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(bx + b.strip.xOffset, by + 10, 2.5, b.h * b.strip.hFrac);
        ctx.globalAlpha = 1;
      }

      // Lit window matrix
      for (const win of b.windows) {
        const twinkle =
          drawRain ? 0.8 + 0.2 * Math.sin(timeSec * win.twinkleSpeed + win.twinklePhase) : 0.9;
        ctx.globalAlpha = win.alpha * twinkle;
        ctx.fillStyle = win.color;
        ctx.fillRect(bx + win.rx, by + win.ry, win.w, win.h);
      }
      ctx.globalAlpha = 1;
    }

    // Hologram Billboards on mid & near layers
    if (layerIdx >= 1) {
      for (const holo of holograms) {
        if (holo.layer !== layerIdx) continue;
        const hx = holo.x + ox;
        const hy = holo.y + oy + 20;
        const shimmer = drawRain ? 0.86 + 0.14 * Math.sin(timeSec * 2.8 + holo.phase) : 0.92;

        ctx.save();
        ctx.globalAlpha = shimmer;

        // Soft hologram glow halo
        ctx.fillStyle = holo.color;
        ctx.globalAlpha = 0.12 * shimmer;
        ctx.fillRect(hx - 4, hy - 4, holo.w + 8, holo.h + 8);

        // Hologram glass panel
        ctx.globalAlpha = 0.24 * shimmer;
        ctx.fillStyle = holo.color;
        ctx.fillRect(hx, hy, holo.w, holo.h);

        // Crisp neon frame
        ctx.globalAlpha = 0.85 * shimmer;
        ctx.strokeStyle = holo.color;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(hx, hy, holo.w, holo.h);

        // Geometric holo graphics / corporate glyph bars
        ctx.fillStyle = holo.accent;
        if (holo.variant === 0) {
          ctx.fillRect(hx + 6, hy + 6, holo.w * 0.56, 3.5);
          ctx.fillRect(hx + 6, hy + 13, holo.w * 0.34, 2.5);
          ctx.strokeStyle = holo.accent;
          ctx.beginPath();
          ctx.arc(hx + holo.w - 11, hy + holo.h * 0.5, 5, 0, Math.PI * 2);
          ctx.stroke();
        } else if (holo.variant === 1) {
          ctx.fillRect(hx + 6, hy + 5, 8, holo.h - 10);
          ctx.fillRect(hx + 18, hy + 7, holo.w - 26, 3);
          ctx.fillRect(hx + 18, hy + 14, (holo.w - 26) * 0.68, 3);
        } else {
          for (let bar = 0; bar < 4; bar++) {
            const bw = (holo.w - 14) * (0.45 + 0.12 * ((bar + 1) % 3));
            ctx.fillRect(hx + 7, hy + 5 + bar * 4.5, bw, 2);
          }
        }

        // Subtle scanlines inside billboard
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#03040A';
        for (let sy = hy + 2; sy < hy + holo.h; sy += 4) {
          ctx.fillRect(hx, sy, holo.w, 1);
        }

        ctx.restore();
      }
    }
  }

  // 5. Ground Mist Glow rising from Night City canyons
  const mistGrad = ctx.createLinearGradient(0, height * 0.72, 0, height);
  mistGrad.addColorStop(0, 'rgba(5, 6, 12, 0)');
  mistGrad.addColorStop(0.65, 'rgba(255, 42, 133, 0.08)');
  mistGrad.addColorStop(1, 'rgba(0, 240, 255, 0.14)');
  ctx.fillStyle = mistGrad;
  ctx.fillRect(0, height * 0.72, width, height * 0.28);

  // 6. Neon Rain Streaks (active only when FX enabled & motion allowed)
  if (drawRain) {
    ctx.lineWidth = 1.15;
    for (const drop of rain) {
      if (dt > 0) {
        drop.y += drop.speed * dt;
        drop.x -= drop.speed * 0.14 * dt;
        if (drop.y - drop.len > height) {
          drop.y = -drop.len - 10;
          drop.x = ((drop.x % (width + 180)) + width + 180) % (width + 180) - 90;
        }
      }
      ctx.globalAlpha = drop.alpha;
      ctx.strokeStyle = drop.color;
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x + drop.len * 0.14, drop.y - drop.len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function drawRainOverlayOnly(
  ctx: CanvasRenderingContext2D,
  scene: CityScene,
  dt: number
) {
  const { width, height, rain } = scene;
  ctx.clearRect(0, 0, width + 2, height + 2);
  ctx.lineWidth = 1.15;
  for (const drop of rain) {
    if (dt > 0) {
      drop.y += drop.speed * dt;
      drop.x -= drop.speed * 0.14 * dt;
      if (drop.y - drop.len > height) {
        drop.y = -drop.len - 10;
        drop.x = ((drop.x % (width + 180)) + width + 180) % (width + 180) - 90;
      }
    }
    ctx.globalAlpha = drop.alpha * 0.72;
    ctx.strokeStyle = drop.color;
    ctx.beginPath();
    ctx.moveTo(drop.x, drop.y);
    ctx.lineTo(drop.x + drop.len * 0.14, drop.y - drop.len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function NightCityBackdrop({
  fxEnabled,
  focusMode,
  intenseFocus = false,
  wallpaperMode,
  wallpaperSrc,
  onWallpaperError,
}: NightCityBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const customLayerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CityScene | null>(null);
  const targetMouseRef = useRef({ x: 0, y: 0 });
  const currentMouseRef = useRef({ x: 0, y: 0 });

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [prefersReducedTransparency, setPrefersReducedTransparency] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
  });
  const [imgFailed, setImgFailed] = useState(false);

  // Reset image failure state whenever wallpaper source or mode changes
  useEffect(() => {
    setImgFailed(false);
  }, [wallpaperMode, wallpaperSrc]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqTransp = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const onMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    const onTranspChange = (e: MediaQueryListEvent) => setPrefersReducedTransparency(e.matches);
    setPrefersReducedMotion(mqMotion.matches);
    setPrefersReducedTransparency(mqTransp.matches);
    mqMotion.addEventListener('change', onMotionChange);
    mqTransp.addEventListener('change', onTranspChange);
    return () => {
      mqMotion.removeEventListener('change', onMotionChange);
      mqTransp.removeEventListener('change', onTranspChange);
    };
  }, []);

  const activeFx = fxEnabled && !prefersReducedMotion;
  const showingCustomWallpaper =
    wallpaperMode !== 'PROCEDURAL' && Boolean(wallpaperSrc) && !imgFailed;

  // Pointer parallax tracking (no React state updates)
  useEffect(() => {
    if (!activeFx) {
      targetMouseRef.current = { x: 0, y: 0 };
      currentMouseRef.current = { x: 0, y: 0 };
      if (customLayerRef.current) {
        customLayerRef.current.style.transform = 'translate3d(0px, 0px, 0) scale(1.04)';
      }
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      targetMouseRef.current = {
        x: (e.clientX / w - 0.5) * 2,
        y: (e.clientY / h - 0.5) * 2,
      };
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [activeFx]);

  // Canvas lifecycle: rAF when activeFx, static crisp skyline when disabled, pause on document.hidden
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Always acquire an alpha-capable 2D context so toggling procedural <-> custom wallpaper
    // never inherits a permanently opaque (alpha: false) backing store.
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();

    const syncSizeAndScene = () => {
      const width = window.innerWidth || 1280;
      const height = window.innerHeight || 720;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sceneRef.current = buildCityScene(width, height);
    };

    const renderStatic = () => {
      const scene = sceneRef.current;
      if (!scene) return;
      if (showingCustomWallpaper) {
        ctx.clearRect(0, 0, scene.width + 2, scene.height + 2);
      } else {
        drawCityFrame(ctx, scene, 0, 0, 0, false, 0);
      }
    };

    syncSizeAndScene();
    renderStatic();

    const onResize = () => {
      const prevW = canvas.width;
      const prevH = canvas.height;
      syncSizeAndScene();
      if (!activeFx || canvas.width !== prevW || canvas.height !== prevH) {
        renderStatic();
      }
    };
    window.addEventListener('resize', onResize, { passive: true });

    if (!activeFx) {
      return () => {
        window.removeEventListener('resize', onResize);
      };
    }

    const tick = (now: number) => {
      if (document.hidden) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      // Smooth lerp toward mouse target (max +-18px horizontal, +-10px vertical)
      const target = targetMouseRef.current;
      const cur = currentMouseRef.current;
      const lerpFactor = 1 - Math.exp(-8 * dt);
      cur.x += (target.x - cur.x) * lerpFactor;
      cur.y += (target.y - cur.y) * lerpFactor;

      const px = -cur.x * 18;
      const py = -cur.y * 10;

      if (showingCustomWallpaper && customLayerRef.current) {
        customLayerRef.current.style.transform = `translate3d(${(px * 0.72).toFixed(2)}px, ${(
          py * 0.72
        ).toFixed(2)}px, 0) scale(1.04)`;
      }

      const scene = sceneRef.current;
      if (scene) {
        if (showingCustomWallpaper) {
          drawRainOverlayOnly(ctx, scene, dt);
        } else {
          drawCityFrame(ctx, scene, now / 1000, px, py, true, dt);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) {
      startLoop();
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeFx, showingCustomWallpaper]);

  return (
    <div
      aria-hidden="true"
      data-backdrop-mode={showingCustomWallpaper ? wallpaperMode : 'PROCEDURAL'}
      data-fx-active={activeFx ? 'true' : 'false'}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#03040A]"
    >
      {/* Custom 4K Wallpaper Layer (when CUSTOM_URL or CUSTOM_FILE is active) */}
      {showingCustomWallpaper && wallpaperSrc && (
        <div
          ref={customLayerRef}
          className="absolute inset-0 will-change-transform"
          style={{ transform: 'translate3d(0px, 0px, 0) scale(1.04)' }}
        >
          <img
            src={wallpaperSrc}
            alt=""
            className="h-full w-full object-cover select-none"
            onError={() => {
              setImgFailed(true);
              onWallpaperError?.();
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#05060C]/35 via-transparent to-[#05060C]/55" />
        </div>
      )}

      {/* Living Night City Canvas (or subtle rain overlay over custom wallpaper) */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block h-full w-full"
      />

      {/* Smart Focus Mode Scrim (GPU opacity transition over pre-blurred scrim) */}
      <div
        data-focus-scrim={focusMode ? 'true' : 'false'}
        className={`fixed inset-0 z-[2] ${
          prefersReducedMotion ? '' : 'transition-opacity duration-500 ease-out'
        } ${focusMode ? 'opacity-100' : 'opacity-0'}`}
        style={{
          backgroundColor: prefersReducedTransparency
            ? intenseFocus
              ? 'rgba(3, 5, 12, 0.96)'
              : 'rgba(4, 6, 14, 0.94)'
            : intenseFocus
            ? 'rgba(3, 5, 12, 0.84)'
            : 'rgba(4, 6, 14, 0.74)',
          backdropFilter: prefersReducedTransparency
            ? 'none'
            : intenseFocus
            ? 'blur(24px) saturate(130%)'
            : 'blur(20px) saturate(140%)',
          WebkitBackdropFilter: prefersReducedTransparency
            ? 'none'
            : intenseFocus
            ? 'blur(24px) saturate(130%)'
            : 'blur(20px) saturate(140%)',
        }}
      />
    </div>
  );
}
