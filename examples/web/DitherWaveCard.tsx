import React, {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

// ============================================================================
// Public Types & Forensic Constants (Clean-Room Implementation)
// ============================================================================

export type RendererMode = 'webgl2' | 'canvas2d';
export type WaveThemeId = 'prism' | 'sunset' | 'lagoon';
export type CardPresetId = 'boarding-pass' | 'deploy' | 'join-call';
export type CardStateKey = 'A' | 'B';
export type TransitionDirection = 'AtoB' | 'BtoA';

export interface ButtonRectCss {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

export interface CardSpec {
  id: CardPresetId;
  index: 0 | 1 | 2;
  title: string;
  theme: WaveThemeId;
  cssWidth: number;
  cssHeight: number;
  cardRadius: number;
  btnRect: ButtonRectCss;
  staggerDelaySec: number;
  durationSec: number;
  waveStart: number;
  waveSpan: number;
  haloRgb: readonly [number, number, number];
}

export interface WavePalette {
  id: WaveThemeId;
  label: string;
  /** 5 stops ordered Lead (rampU=0) -> Trail (rampU=1) */
  hexStops: readonly [string, string, string, string, string];
  rgbStops: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  coreLiftRgb: readonly [number, number, number];
  lateralShift: number;
}

export interface SurfaceMetrics {
  activeRenderer: RendererMode;
  requestedRenderer: RendererMode;
  dpr: number;
  pitchPhysPx: number;
  backingWidth: number;
  backingHeight: number;
  webglErrors: string[];
  contextLostCount: number;
  lastDrawMs: number;
}

export interface DitherWaveSurfaceHandle {
  drawFrame: (
    progress: number,
    direction: TransitionDirection,
    rendererOverride?: RendererMode
  ) => number;
  setVisible: (opacity: number) => void;
  getMetrics: () => SurfaceMetrics;
  rebuildTextures: () => void;
}

/**
 * Canonical 4x4 Bayer ordered dither matrix (16/16 forensic match, rho = 1.000).
 * Always indexed statically in card-local cell coordinates (never scrolled).
 */
export const BAYER_4X4: readonly number[] = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

export const DEFAULT_CELL_CSS_PX = 4.0;
export const DEFAULT_FILL_RATIO = 0.75; // 3px fill + 1px dark gutter @ 1x (6px + 2px @ 2x)
export const MAX_DPR = 2.0;

/** Dark-mode UI surface design tokens matching forensic measurements. */
export const DARK_UI_TOKENS = {
  backdrop: '#0A0A0A',
  cardSurface: '#181818',
  insetSurface: '#252525',
  insetHairline: '#363636',
  ctaPrimaryBg: '#FDFDFD',
  ctaPrimaryText: '#111111',
  ctaSecondaryBg: '#353535',
  ctaSecondaryText: '#FFFFFF',
  textPrimary: '#FFFFFF',
  textMuted: '#919191',
  liveGreen: '#4AEE77',
} as const;

function hexToNormRgb(hex: string): readonly [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b] as const;
}

/**
 * Multi-stop chromatic wave palettes ordered Lead (rampU=0) -> Trail (rampU=1).
 * - Prism (Card 0): Amber/Crimson leading -> Magenta/Orchid -> Indigo trail
 * - Sunset (Card 1): Crimson leading -> Scarlet -> Peach/Cream crest core -> Tangerine -> Gold trail
 * - Lagoon (Card 2): Iris/Cobalt leading & rim -> Lagoon -> Aqua -> Mint trail
 */
export const DITHER_PALETTES: Record<WaveThemeId, WavePalette> = {
  prism: {
    id: 'prism',
    label: 'Prism',
    hexStops: ['#C2682A', '#DB263D', '#B82684', '#8F23D1', '#613EE7'],
    rgbStops: [
      hexToNormRgb('#C2682A'),
      hexToNormRgb('#DB263D'),
      hexToNormRgb('#B82684'),
      hexToNormRgb('#8F23D1'),
      hexToNormRgb('#613EE7'),
    ],
    coreLiftRgb: hexToNormRgb('#FFD9E6'),
    lateralShift: 0.28,
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset',
    hexStops: ['#DC1E31', '#CE3B2B', '#F0C8B8', '#CA6A30', '#C1A934'],
    rgbStops: [
      hexToNormRgb('#DC1E31'),
      hexToNormRgb('#CE3B2B'),
      hexToNormRgb('#F0C8B8'),
      hexToNormRgb('#CA6A30'),
      hexToNormRgb('#C1A934'),
    ],
    coreLiftRgb: hexToNormRgb('#FFF0E6'),
    lateralShift: 0.14,
  },
  lagoon: {
    id: 'lagoon',
    label: 'Lagoon',
    hexStops: ['#6D66E0', '#4273B8', '#38A4B3', '#2CAEA5', '#43AC83'],
    rgbStops: [
      hexToNormRgb('#6D66E0'),
      hexToNormRgb('#4273B8'),
      hexToNormRgb('#38A4B3'),
      hexToNormRgb('#2CAEA5'),
      hexToNormRgb('#43AC83'),
    ],
    coreLiftRgb: hexToNormRgb('#D2F4FF'),
    lateralShift: 0.16,
  },
};

/**
 * Exact 3-card bento geometry (multiples of 4 CSS px cell pitch) matching
 * the video's horizontal 2-column showcase layout and staggered cadence.
 */
export const CARD_SPECS: readonly CardSpec[] = [
  {
    id: 'boarding-pass',
    index: 0,
    title: 'Boarding Pass',
    theme: 'prism',
    cssWidth: 352,
    cssHeight: 400,
    cardRadius: 24,
    btnRect: { x: 28, y: 328, w: 296, h: 48, r: 24 },
    staggerDelaySec: 0.05,
    durationSec: 2.35,
    waveStart: 0.21,
    waveSpan: 0.27,
    haloRgb: [194, 48, 128],
  },
  {
    id: 'deploy',
    index: 1,
    title: 'Deploy',
    theme: 'sunset',
    cssWidth: 460,
    cssHeight: 308,
    cardRadius: 24,
    btnRect: { x: 24, y: 236, w: 412, h: 48, r: 24 },
    staggerDelaySec: 0.28,
    durationSec: 2.35,
    waveStart: 0.21,
    waveSpan: 0.25,
    haloRgb: [220, 92, 46],
  },
  {
    id: 'join-call',
    index: 2,
    title: 'Join Call',
    theme: 'lagoon',
    cssWidth: 460,
    cssHeight: 76,
    cardRadius: 38,
    btnRect: { x: 332, y: 15, w: 112, h: 46, r: 23 },
    staggerDelaySec: 0.62,
    durationSec: 2.35,
    waveStart: 0.21,
    waveSpan: 0.30,
    haloRgb: [66, 152, 198],
  },
] as const;

// ============================================================================
// Pure Math Helpers (Shared by WebGL2 Uniforms, Canvas2D Fallback & Debug)
// ============================================================================

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function sdRoundedBox(
  px: number,
  py: number,
  bx: number,
  by: number,
  r: number
): number {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Compute tactile Phase 0 press-in scale (0.983x trough around ~145ms).
 */
export function computePressScale(progress: number, reducedMotion: boolean): number {
  if (reducedMotion || progress <= 0 || progress >= 0.13) return 1.0;
  return 1.0 - 0.017 * Math.sin((Math.PI * progress) / 0.13);
}

/**
 * Compute max signed distance from button pill SDF to the card's 4 corners.
 */
export function computeMaxWaveDist(
  width: number,
  height: number,
  btnRect: ButtonRectCss,
  scale = 1
): number {
  const cx = (btnRect.x + btnRect.w * 0.5) * scale;
  const cy = (btnRect.y + btnRect.h * 0.5) * scale;
  const hx = btnRect.w * 0.5 * scale * 0.46;
  const hy = btnRect.h * 0.5 * scale * 0.46;
  const hr = btnRect.r * scale * 0.46;
  const W = width * scale;
  const H = height * scale;
  const corners: readonly (readonly [number, number])[] = [
    [0, 0],
    [W, 0],
    [0, H],
    [W, H],
  ];
  let maxD = 1;
  for (const [x, y] of corners) {
    const d = sdRoundedBox(x - cx, y - cy, hx, hy, hr);
    if (d > maxD) maxD = d;
  }
  return maxD;
}

export interface WavePhaseParams {
  phase: 'idle' | 'press-in' | 'gather-pinch' | 'wave-sweep' | 'rim-settle';
  tGather: number;
  tWave: number;
  R: number;
  bandW: number;
  pinchEnv: number;
  bulgePeak: number;
  rimDecay: number;
  haloAlpha: number;
}

export function evaluateWavePhaseParams(
  progress: number,
  spec: CardSpec,
  pitchPx: number,
  dpr: number
): WavePhaseParams {
  if (progress <= 0 || progress >= 1) {
    return {
      phase: 'idle',
      tGather: 0,
      tWave: 0,
      R: 0,
      bandW: pitchPx * 18,
      pinchEnv: 0,
      bulgePeak: 0,
      rimDecay: 0,
      haloAlpha: 0,
    };
  }
  const tGather = clamp((progress - 0.03) / 0.22, 0, 1);
  const tWave = clamp((progress - spec.waveStart) / spec.waveSpan, 0, 1);
  const eWave = 1 - Math.pow(1 - tWave, 2.25);
  const maxDist = computeMaxWaveDist(spec.cssWidth, spec.cssHeight, spec.btnRect, dpr);
  const bandW = pitchPx * (18.0 + 4.5 * Math.sin(tWave * Math.PI));
  const R = eWave * (maxDist + bandW * 0.72);
  const pinchEnv =
    Math.sin(tGather * Math.PI) * (1 - smoothstep(0.0, 0.32, tWave));
  const bulgePeak =
    smoothstep(0.0, 0.1, tWave) * (1 - smoothstep(0.68, 0.94, progress));
  const rimDecay =
    Math.exp(-Math.max(progress - 0.48, 0) * 3.2) *
    (1 - smoothstep(0.88, 0.985, progress));
  const haloAlpha =
    smoothstep(0.18, 0.42, tWave) *
    (1 - smoothstep(0.55, 0.92, progress)) *
    0.42;

  let phase: WavePhaseParams['phase'] = 'rim-settle';
  if (progress < 0.09) phase = 'press-in';
  else if (progress < spec.waveStart + 0.03) phase = 'gather-pinch';
  else if (tWave < 0.95) phase = 'wave-sweep';

  return {
    phase,
    tGather,
    tWave,
    R,
    bandW,
    pinchEnv,
    bulgePeak,
    rimDecay,
    haloAlpha,
  };
}

// ============================================================================
// 5x7 Dot-Matrix Bitmap Font & Card Visual Helpers (Clean-Room)
// ============================================================================

export const PIXEL_FONT_5X7: Record<string, readonly string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['00', '00', '11', '00', '11', '00', '00'],
  '.': ['00', '00', '00', '00', '00', '11', '11'],
};

const CHECKMARK_BADGE_11X11: readonly string[] = [
  '00011111000',
  '00111111100',
  '01111111110',
  '11111110111',
  '11111100111',
  '11011001111',
  '11000011111',
  '11100111111',
  '01111111110',
  '00111111100',
  '00011111000',
];

const SPARKLE_5X5: readonly string[] = [
  '00100',
  '00100',
  '11011',
  '00100',
  '00100',
];

/** Deterministic 2D pixel barcode grid (60 cols x 12 rows on exact 4px pitch). */
const BARCODE_ROWS: readonly string[] = (() => {
  const cols = 60;
  const rows = 12;
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      if (c <= 3 || c === 5 || c === 7 || c === 52 || c === 54 || c >= 56) {
        line += c === 4 || c === 6 || c === 53 || c === 55 ? '0' : '1';
      } else if (c === 8 || c === 9 || c === 50 || c === 51) {
        line += '0';
      } else {
        const hash = ((c * 37 + r * 17 + (c ^ r) * 13) * 2654435761) >>> 24;
        const dense = r === 0 || r === rows - 1 ? 115 : 138;
        line += hash < dense ? '1' : '0';
      }
    }
    out.push(line);
  }
  return out;
})();

interface AvatarPalette {
  name: string;
  bgTop: string;
  bgBot: string;
  skin: string;
  hair: string;
  shirt: string;
  accent: string;
}

const CALL_AVATARS: readonly AvatarPalette[] = [
  {
    name: 'Maya',
    bgTop: '#314563',
    bgBot: '#1B2538',
    skin: '#F1C29B',
    hair: '#221C2A',
    shirt: '#D85A7F',
    accent: '#FFD0A6',
  },
  {
    name: 'Liam',
    bgTop: '#4A5D7A',
    bgBot: '#243248',
    skin: '#E6B18A',
    hair: '#54382A',
    shirt: '#4EA1D9',
    accent: '#C9E5FF',
  },
  {
    name: 'Kai',
    bgTop: '#3C5446',
    bgBot: '#1E2D25',
    skin: '#F3D1B0',
    hair: '#B89B5E',
    shirt: '#E2A03F',
    accent: '#FFF2CC',
  },
  {
    name: 'You',
    bgTop: '#3E3A68',
    bgBot: '#211F3A',
    skin: '#E0A882',
    hair: '#1A1A22',
    shirt: '#4AEE77',
    accent: '#A7F3D0',
  },
];

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function measureDotMatrixText(text: string, cell: number): number {
  let cols = 0;
  for (let i = 0; i < text.length; i++) {
    const glyph = PIXEL_FONT_5X7[text[i]];
    if (!glyph) continue;
    cols += glyph[0].length + (i < text.length - 1 ? 1 : 0);
  }
  return cols * cell;
}

function drawDotMatrixText(
  ctx: CanvasRenderingContext2D,
  text: string,
  startX: number,
  startY: number,
  cell: number,
  color: string
): void {
  ctx.fillStyle = color;
  const fill = Math.max(1, Math.round(cell * 0.72));
  let cursorX = Math.round(startX / cell) * cell;
  const baseY = Math.round(startY / cell) * cell;
  for (let i = 0; i < text.length; i++) {
    const glyph = PIXEL_FONT_5X7[text[i]];
    if (!glyph) continue;
    for (let r = 0; r < glyph.length; r++) {
      const row = glyph[r];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === '1') {
          ctx.fillRect(cursorX + c * cell, baseY + r * cell, fill, fill);
        }
      }
    }
    cursorX += (glyph[0].length + 1) * cell;
  }
}

function drawAvatarOnCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  av: AvatarPalette,
  showLiveDot: boolean
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createLinearGradient(cx, cy - radius, cx, cy + radius);
  grad.addColorStop(0, av.bgTop);
  grad.addColorStop(1, av.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  // Shoulders / torso
  ctx.fillStyle = av.shirt;
  ctx.beginPath();
  ctx.ellipse(cx, cy + radius * 0.92, radius * 0.74, radius * 0.56, 0, 0, Math.PI * 2);
  ctx.fill();

  // Back hair halo
  ctx.fillStyle = av.hair;
  ctx.beginPath();
  ctx.arc(cx, cy - radius * 0.14, radius * 0.44, 0, Math.PI * 2);
  ctx.fill();

  // Head
  ctx.fillStyle = av.skin;
  ctx.beginPath();
  ctx.ellipse(cx, cy - radius * 0.08, radius * 0.34, radius * 0.39, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair cap
  ctx.fillStyle = av.hair;
  ctx.beginPath();
  ctx.arc(cx, cy - radius * 0.22, radius * 0.35, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#1B1B22';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.12, cy - radius * 0.09, radius * 0.045, 0, Math.PI * 2);
  ctx.arc(cx + radius * 0.12, cy - radius * 0.09, radius * 0.045, 0, Math.PI * 2);
  ctx.fill();

  // Gentle highlight rim
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 0.6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Dark separation ring
  ctx.strokeStyle = DARK_UI_TOKENS.cardSurface;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 0.5, 0, Math.PI * 2);
  ctx.stroke();

  if (showLiveDot) {
    ctx.fillStyle = DARK_UI_TOKENS.liveGreen;
    ctx.beginPath();
    ctx.arc(cx + radius * 0.68, cy + radius * 0.68, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = DARK_UI_TOKENS.cardSurface;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

/**
 * Pixel-accurate offscreen Canvas2D rasterizer for State A and State B of all 3 cards.
 * Uses pure local vector & dot-matrix drawing (zero external images or CORS taint).
 */
export function renderCardCanvasState(
  ctx: CanvasRenderingContext2D,
  preset: CardPresetId,
  state: CardStateKey,
  dpr: number
): void {
  const spec = CARD_SPECS.find((c) => c.id === preset) ?? CARD_SPECS[0];
  const W = spec.cssWidth;
  const H = spec.cssHeight;
  const fontStack =
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif';

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Fill full backing rect with solid cardSurface (#181818) without outer stroke/clip so
  // UV clamping during Phase 1 inward pinch never smears corners or border strokes inward.
  ctx.fillStyle = DARK_UI_TOKENS.cardSurface;
  ctx.fillRect(0, 0, W, H);

  const btn = spec.btnRect;

  if (preset === 'boarding-pass') {
    if (state === 'A') {
      // Crisp geometric airplane icon centered at top (splits into 5-band rainbow on crest)
      ctx.save();
      ctx.translate(W * 0.5, 50);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(0, -20);
      ctx.lineTo(3.5, -13);
      ctx.lineTo(3.5, -4);
      ctx.lineTo(20, 5);
      ctx.lineTo(20, 10);
      ctx.lineTo(3.5, 5.5);
      ctx.lineTo(3.5, 14);
      ctx.lineTo(9, 18);
      ctx.lineTo(9, 21.5);
      ctx.lineTo(0, 19);
      ctx.lineTo(-9, 21.5);
      ctx.lineTo(-9, 18);
      ctx.lineTo(-3.5, 14);
      ctx.lineTo(-3.5, 5.5);
      ctx.lineTo(-20, 10);
      ctx.lineTo(-20, 5);
      ctx.lineTo(-3.5, -4);
      ctx.lineTo(-3.5, -13);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Flight route
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.font = `500 13.5px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('JL 001 · SFO \u2192 NRT', W * 0.5, 90);

      // 5x7 Dot-matrix departure time
      const timeStr = '11:45';
      const timeW = measureDotMatrixText(timeStr, 4);
      const totalRowW = timeW + 8 + 54;
      const startX = (W - totalRowW) * 0.5;
      drawDotMatrixText(ctx, timeStr, startX, 110, 4, '#FFFFFF');
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.font = `500 15px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('departs', startX + timeW + 10, 136);

      // Inset info panel
      drawRoundedRectPath(ctx, 28, 160, W - 56, 140, 14);
      ctx.fillStyle = DARK_UI_TOKENS.insetSurface;
      ctx.fill();

      const rows: readonly [string, string][] = [
        ['Passenger', 'Alex Chen'],
        ['Seat', '14A · Window'],
        ['Bags', '1 cabin · 1 checked'],
      ];
      rows.forEach(([label, value], idx) => {
        const ry = 160 + idx * 46.6;
        if (idx > 0) {
          ctx.fillStyle = DARK_UI_TOKENS.insetHairline;
          ctx.fillRect(44, ry, W - 88, 1);
        }
        ctx.font = `500 14px ${fontStack}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = DARK_UI_TOKENS.textMuted;
        ctx.fillText(label, 44, ry + 23.3);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(value, W - 44, ry + 23.3);
      });

      // Primary CTA pill
      drawRoundedRectPath(ctx, btn.x, btn.y, btn.w, btn.h, btn.r);
      ctx.fillStyle = DARK_UI_TOKENS.ctaPrimaryBg;
      ctx.fill();
      ctx.fillStyle = DARK_UI_TOKENS.ctaPrimaryText;
      ctx.font = `600 15px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Check In', btn.x + btn.w * 0.5, btn.y + btn.h * 0.5 + 0.5);
    } else {
      // State B: Live Green 11x11 dot-matrix checkmark disc
      const badgeCell = 4;
      const badgeSize = 11 * badgeCell;
      const bx0 = Math.round((W - badgeSize) * 0.5 / 4) * 4;
      const by0 = 28;
      ctx.fillStyle = DARK_UI_TOKENS.liveGreen;
      for (let r = 0; r < CHECKMARK_BADGE_11X11.length; r++) {
        for (let c = 0; c < CHECKMARK_BADGE_11X11[r].length; c++) {
          if (CHECKMARK_BADGE_11X11[r][c] === '1') {
            ctx.fillRect(bx0 + c * badgeCell, by0 + r * badgeCell, 3, 3);
          }
        }
      }

      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.font = `500 13.5px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Boarding pass · Alex Chen', W * 0.5, 90);

      const timeStr = '11:10';
      const timeW = measureDotMatrixText(timeStr, 4);
      const totalRowW = timeW + 8 + 64;
      const startX = (W - totalRowW) * 0.5;
      drawDotMatrixText(ctx, timeStr, startX, 110, 4, '#FFFFFF');
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.font = `500 15px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('boarding', startX + timeW + 10, 136);

      // Inset panel with Gate / Seat / Group + 4px pixel barcode
      drawRoundedRectPath(ctx, 28, 160, W - 56, 140, 14);
      ctx.fillStyle = DARK_UI_TOKENS.insetSurface;
      ctx.fill();

      const cols: readonly [string, string, CanvasTextAlign, number][] = [
        ['Gate', 'G12', 'left', 44],
        ['Seat', '14A', 'center', W * 0.5],
        ['Group', '2', 'right', W - 44],
      ];
      cols.forEach(([label, value, align, x]) => {
        ctx.textAlign = align;
        ctx.textBaseline = 'top';
        ctx.fillStyle = DARK_UI_TOKENS.textMuted;
        ctx.font = `500 12.5px ${fontStack}`;
        ctx.fillText(label, x, 174);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `600 15.5px ${fontStack}`;
        ctx.fillText(value, x, 194);
      });

      // Pixel barcode locked to exact 4px pitch (3px fill + 1px gutter)
      const bcX = 56;
      const bcY = 232;
      ctx.fillStyle = '#F5F5F5';
      for (let r = 0; r < BARCODE_ROWS.length; r++) {
        const row = BARCODE_ROWS[r];
        for (let c = 0; c < row.length; c++) {
          if (row[c] === '1') {
            ctx.fillRect(bcX + c * 4, bcY + r * 4, 3, 3);
          }
        }
      }

      // Secondary CTA pill
      drawRoundedRectPath(ctx, btn.x, btn.y, btn.w, btn.h, btn.r);
      ctx.fillStyle = DARK_UI_TOKENS.ctaSecondaryBg;
      ctx.fill();
      ctx.fillStyle = DARK_UI_TOKENS.ctaSecondaryText;
      ctx.font = `600 15px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Checked In', btn.x + btn.w * 0.5, btn.y + btn.h * 0.5 + 0.5);
    }
  } else if (preset === 'deploy') {
    if (state === 'A') {
      // Top header row (curves strongly toward bottom button during inward pinch!)
      ctx.font = `600 16px ${fontStack}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('Deploy to production', 26, 36);

      ctx.font = `500 14px ${fontStack}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.fillText('nova-edge', W - 26, 36);

      // Center hero 5x7 dot-matrix version 2.5.0
      const verStr = '2.5.0';
      const verW = measureDotMatrixText(verStr, 4);
      const totalW = verW + 10 + 84;
      const vx = (W - totalW) * 0.5;
      drawDotMatrixText(ctx, verStr, vx, 72, 4, '#FFFFFF');
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.font = `500 15px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('new release', vx + verW + 10, 98);

      // Inset build metrics panel
      drawRoundedRectPath(ctx, 24, 120, W - 48, 94, 14);
      ctx.fillStyle = DARK_UI_TOKENS.insetSurface;
      ctx.fill();
      ctx.fillStyle = DARK_UI_TOKENS.insetHairline;
      ctx.fillRect(40, 167, W - 80, 1);

      const rows: readonly [string, string, number][] = [
        ['Changes', '12 commits from main', 143.5],
        ['Checks', '24 of 24 passed', 190.5],
      ];
      rows.forEach(([l, v, y]) => {
        ctx.font = `500 14px ${fontStack}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = DARK_UI_TOKENS.textMuted;
        ctx.fillText(l, 40, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(v, W - 40, y);
      });

      // CTA pill
      drawRoundedRectPath(ctx, btn.x, btn.y, btn.w, btn.h, btn.r);
      ctx.fillStyle = DARK_UI_TOKENS.ctaPrimaryBg;
      ctx.fill();
      ctx.fillStyle = DARK_UI_TOKENS.ctaPrimaryText;
      ctx.font = `600 15px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Deploy', btn.x + btn.w * 0.5, btn.y + btn.h * 0.5 + 0.5);
    } else {
      // State B: Live Green dot-matrix sparkle + Live in production
      ctx.fillStyle = DARK_UI_TOKENS.liveGreen;
      const sx = 24;
      const sy = 28;
      for (let r = 0; r < SPARKLE_5X5.length; r++) {
        for (let c = 0; c < SPARKLE_5X5[r].length; c++) {
          if (SPARKLE_5X5[r][c] === '1') {
            ctx.fillRect(sx + c * 3, sy + r * 3, 2.2, 2.2);
          }
        }
      }
      ctx.font = `600 16px ${fontStack}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('Live in production', 46, 36);

      ctx.font = `500 14px ${fontStack}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.fillText('Took 38 s', W - 26, 36);

      const verStr = '2.5.0';
      const verW = measureDotMatrixText(verStr, 4);
      const totalW = verW + 10 + 46;
      const vx = (W - totalW) * 0.5;
      drawDotMatrixText(ctx, verStr, vx, 72, 4, '#FFFFFF');
      ctx.fillStyle = DARK_UI_TOKENS.textMuted;
      ctx.font = `500 15px ${fontStack}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('is live', vx + verW + 10, 98);

      drawRoundedRectPath(ctx, 24, 120, W - 48, 94, 14);
      ctx.fillStyle = DARK_UI_TOKENS.insetSurface;
      ctx.fill();
      ctx.fillStyle = DARK_UI_TOKENS.insetHairline;
      ctx.fillRect(40, 167, W - 80, 1);

      const rows: readonly [string, string, number][] = [
        ['Users on it', '100%', 143.5],
        ['Rollback', '2.4.3, one click', 190.5],
      ];
      rows.forEach(([l, v, y]) => {
        ctx.font = `500 14px ${fontStack}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = DARK_UI_TOKENS.textMuted;
        ctx.fillText(l, 40, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(v, W - 40, y);
      });

      drawRoundedRectPath(ctx, btn.x, btn.y, btn.w, btn.h, btn.r);
      ctx.fillStyle = DARK_UI_TOKENS.ctaSecondaryBg;
      ctx.fill();
      ctx.fillStyle = DARK_UI_TOKENS.ctaSecondaryText;
      ctx.font = `600 15px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Deployed', btn.x + btn.w * 0.5, btn.y + btn.h * 0.5 + 0.5);
    }
  } else {
    // Card 2: Join Call capsule pill (460 x 76, right-side CTA sweeping R->L)
    const count = state === 'A' ? 3 : 4;
    const radius = 17;
    const stepX = 24;
    const startCx = 36;
    for (let i = 0; i < count; i++) {
      drawAvatarOnCanvas(
        ctx,
        startCx + i * stepX,
        H * 0.5,
        radius,
        CALL_AVATARS[i],
        state === 'B' && i === 3
      );
    }

    const textX = state === 'A' ? 116 : 140;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 15px ${fontStack}`;
    ctx.fillText(state === 'A' ? 'Design review' : "You're in", textX, 29);

    ctx.fillStyle = DARK_UI_TOKENS.textMuted;
    ctx.font = `500 13px ${fontStack}`;
    ctx.fillText(
      state === 'A' ? 'Maya, Liam and Kai waiting' : '4 on the call · 00:12',
      textX,
      49
    );

    drawRoundedRectPath(ctx, btn.x, btn.y, btn.w, btn.h, btn.r);
    ctx.fillStyle =
      state === 'A' ? DARK_UI_TOKENS.ctaPrimaryBg : DARK_UI_TOKENS.ctaSecondaryBg;
    ctx.fill();
    ctx.fillStyle =
      state === 'A'
        ? DARK_UI_TOKENS.ctaPrimaryText
        : DARK_UI_TOKENS.ctaSecondaryText;
    ctx.font = `600 14.5px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      state === 'A' ? 'Join Call' : 'Leave',
      btn.x + btn.w * 0.5,
      btn.y + btn.h * 0.5 + 0.5
    );
  }

  ctx.restore();
}

// ============================================================================
// WebGL2 Single-Pass Fragment Shader (GLSL ES 3.00)
// ============================================================================

export const DITHER_WAVE_VERT_GLSL = `#version 300 es
precision highp float;

out vec2 vTopUv;

void main() {
  // Single fullscreen triangle (zero vertex buffer needed)
  vec2 pos = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  // Top-left UV space (0,0 = top-left, 1,1 = bottom-right) matching UNPACK_FLIP_Y_WEBGL = false
  vTopUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const DITHER_WAVE_FRAG_GLSL = `#version 300 es
precision highp float;

in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uTexFrom;
uniform sampler2D uTexTo;
uniform vec2  uResolution;      // Physical backing-store size (CSS * dpr)
uniform float uDpr;             // Capped DPR (<= 2.0)
uniform float uCellCssPx;       // Logical cell pitch (4.0 CSS px)
uniform float uFillRatio;       // LED duty cycle (0.75 = 3px fill + 1px gutter)
uniform float uCardRadiusPx;    // Card corner radius in physical px
uniform vec2  uBtnCenterPx;     // CTA pill center in physical top-left px
uniform vec2  uBtnHalfPx;       // CTA pill half-size in physical px
uniform float uBtnRadiusPx;     // CTA pill corner radius in physical px
uniform float uMaxWaveDistPx;   // Max pill-SDF distance to farthest corner
uniform float uWaveStart;       // Normalized wave launch progress
uniform float uWaveSpan;        // Normalized wave transit duration
uniform float uProgress;        // Normalized transition progress [0..1]
uniform vec3  uPalette[5];      // 5-stop chromatic wave ramp (Lead -> Trail)
uniform vec3  uCoreLift;        // Desaturated crest highlight tint
uniform float uLateralShift;    // Subtle lateral hue modulation across card X

// Canonical static 4x4 Bayer matrix (16/16 forensic rank match, rho = 1.000)
const float BAYER4[16] = float[16](
   0.0,  8.0,  2.0, 10.0,
  12.0,  4.0, 14.0,  6.0,
   3.0, 11.0,  1.0,  9.0,
  15.0,  7.0, 13.0,  5.0
);

float bayer4(ivec2 cell) {
  int x = ((cell.x % 4) + 4) % 4;
  int y = ((cell.y % 4) + 4) % 4;
  return (BAYER4[y * 4 + x] + 0.5) / 16.0;
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 sampleRamp(float t) {
  float x = clamp(t, 0.0, 1.0) * 4.0;
  int i = min(int(floor(x)), 3);
  return mix(uPalette[i], uPalette[i + 1], fract(x));
}

// 5-tap energy-conserving spectral dispersion sample in top-left UV space.
// offsets[-1..+1] map Blue(-1.0) -> Cyan(-0.5) -> Green-Yellow(0.0) -> Amber(+0.5) -> Red(+1.0).
vec3 sampleDispersed(sampler2D tex, vec2 uv, vec2 dispUv) {
  const float offsets[5] = float[5](-1.0, -0.5, 0.0, 0.5, 1.0);
  const vec3 weights[5] = vec3[5](
    vec3(0.00, 0.08, 0.56), // deep blue
    vec3(0.04, 0.34, 0.36), // cyan
    vec3(0.22, 0.40, 0.08), // green-yellow
    vec3(0.38, 0.16, 0.00), // amber
    vec3(0.36, 0.02, 0.00)  // crimson red
  );
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    vec2 suv = clamp(uv + dispUv * offsets[i], vec2(0.001), vec2(0.999));
    acc += texture(tex, suv).rgb * weights[i];
  }
  return acc;
}

void main() {
  // Top-left physical pixel coordinate (+y down)
  vec2 px = vTopUv * uResolution;

  // Card rounded-rectangle clip mask (premultiplied alpha output)
  float sdCard = sdRoundedBox(px - 0.5 * uResolution, 0.5 * uResolution, uCardRadiusPx);
  float cardAlpha = 1.0 - smoothstep(-0.75, 0.75, sdCard);
  if (cardAlpha <= 0.001) discard;

  // 1. DPR-snapped integer physical cell pitch -> ZERO fractional moire
  float pitch = max(2.0, round(uCellCssPx * uDpr));
  ivec2 cellId = ivec2(floor(px / pitch));
  vec2  cellF  = fract(px / pitch);
  vec2  cellPx = (vec2(cellId) + 0.5) * pitch;

  // 2. Expanding button-pill SDF (alpha = 0.46 matches forensic 38% tighter fit than circle)
  float sdBtnCell = sdRoundedBox(cellPx - uBtnCenterPx, uBtnHalfPx * 0.46, uBtnRadiusPx * 0.46);
  float sdBtnExact = sdRoundedBox(cellPx - uBtnCenterPx, uBtnHalfPx, uBtnRadiusPx);
  float sdBtnPx = sdRoundedBox(px - uBtnCenterPx, uBtnHalfPx, uBtnRadiusPx);
  float sdBtnWavePx = sdRoundedBox(px - uBtnCenterPx, uBtnHalfPx * 0.46, uBtnRadiusPx * 0.46);

  vec2 toBtnCell = cellPx - uBtnCenterPx;
  float theta = atan(toBtnCell.y, toBtnCell.x);
  float wobble = pitch * 0.95 * sin(3.0 * theta + uProgress * 8.0) * sin(2.0 * theta - 1.1);
  float dWave = sdBtnCell + wobble;

  // Smooth per-pixel radial outward vector for distortion-free typography refraction
  vec2 toBtnPx = px - uBtnCenterPx;
  vec2 dirPx = normalize(toBtnPx + vec2(1e-4));

  // 3. Normalized phase clocks
  float tGather = clamp((uProgress - 0.03) / 0.22, 0.0, 1.0);
  float tWave   = clamp((uProgress - uWaveStart) / max(uWaveSpan, 0.05), 0.0, 1.0);
  float eWave   = 1.0 - pow(1.0 - tWave, 2.25);
  float bandW   = pitch * mix(18.0, 22.5, sin(tWave * 3.14159265));
  float R       = eWave * (uMaxWaveDistPx + bandW * 0.72);
  float s       = dWave - R; // > 0 ahead of crest, < 0 behind crest
  float sPx     = sdBtnWavePx - R;

  float b = bayer4(cellId);

  // 4. Sign-reversing optical refraction + 5-tap spectral dispersion
  // Inverse mapping in top-left (+y down) space:
  //   - Phase 1 inward pull toward button (-dir) => sample OUTWARD (+dir) with Red at +dir (R - B > 0)
  //   - Phase 2 outward bulge away from button (+dir) => sample INWARD (-dir) with Red at -dir (R - B < 0)
  // Keep CTA pill interior undistorted during Phase 1 Bayer dissolution (outsideBtn = 0 inside button).
  float outsideBtn = smoothstep(0.0, pitch * 2.0, sdBtnPx);
  float pinchEnv = sin(tGather * 3.14159265) * (1.0 - smoothstep(0.0, 0.30, tWave));
  float bulgeEnv = exp(-pow((sPx - bandW * 0.48) / (bandW * 0.50), 2.0))
                 * smoothstep(0.0, 0.08, tWave)
                 * (1.0 - smoothstep(0.68, 0.94, uProgress));

  float pinchFalloff = exp(-max(sdBtnPx, 0.0) / max(uMaxWaveDistPx * 1.15, 1.0));
  float pinchMag = 16.0 * uDpr * pinchEnv * pinchFalloff * outsideBtn;
  float bulgeMag =  7.0 * uDpr * bulgeEnv * outsideBtn;

  vec2 sampleOffsetPx = dirPx * (pinchMag - bulgeMag);
  vec2 chromPx        = dirPx * ((7.0 * uDpr * pinchEnv * pinchFalloff - 4.8 * uDpr * bulgeEnv) * outsideBtn);

  vec2 sampleUvFrom = clamp((px + sampleOffsetPx) / uResolution, vec2(0.001), vec2(0.999));
  vec3 colFrom = (length(chromPx) > 0.25)
    ? sampleDispersed(uTexFrom, sampleUvFrom, chromPx / uResolution)
    : texture(uTexFrom, sampleUvFrom).rgb;

  // Phase 1 button-pill canonical 4x4 Bayer dissolve:
  // Keeps connected full cells when keepAmt=1 (exact white '+' crosses at 10/16),
  // shrinking cleanly to 0 across the entire button pill (no center strip or corner slivers).
  if (min(sdBtnExact, sdBtnPx) <= 0.5 && tGather > 0.0) {
    float keepLevel = 1.0 - smoothstep(0.02, 0.94, tGather);
    float btnCellScale = smoothstep(0.0, 0.12, keepLevel - b);
    vec2 dBtnCell = abs(cellF - 0.5);
    float btnHalf = 0.5 * btnCellScale;
    float btnAa = min(0.35 / pitch, 0.05);
    float btnSq = (btnCellScale >= 0.995)
      ? 1.0
      : (1.0 - smoothstep(btnHalf - btnAa, btnHalf + btnAa, max(dBtnCell.x, dBtnCell.y)))
        * step(0.02, btnCellScale);
    colFrom = mix(vec3(0.094), colFrom, btnSq);
  }

  // 5. Behind-wave State B resolve: 4px pixel-grid + RGB split + L-gutter -> crisp native UI
  float resolveProg = clamp((-s) / (bandW * 1.40), 0.0, 1.0);
  vec2 cellUv = clamp(cellPx / uResolution, vec2(0.001), vec2(0.999));
  float splitB = (1.0 - resolveProg) * 5.0 * uDpr / uResolution.x;
  vec3 colToPix = vec3(
    texture(uTexTo, clamp(cellUv + vec2( splitB, 0.0), vec2(0.001), vec2(0.999))).r,
    texture(uTexTo, cellUv).g,
    texture(uTexTo, clamp(cellUv + vec2(-splitB, 0.0), vec2(0.001), vec2(0.999))).b
  );
  // L-shaped dark cell gutter aligned to [0, fillRatio] x [0, fillRatio]
  float lGutterMask = step(cellF.x, uFillRatio) * step(cellF.y, uFillRatio);
  colToPix *= mix(0.28, 1.0, lGutterMask);
  vec3 colToCrisp = texture(uTexTo, vTopUv).rgb;
  float crispMix = smoothstep(b - 0.10, b + 0.10, resolveProg);
  // Guarantee 100% crisp resolved State B once progress passes 0.90
  crispMix = max(crispMix, smoothstep(0.84, 0.94, uProgress));
  vec3 colTo = mix(colToPix, colToCrisp, crispMix);

  // Crossfade underlying UI across crest center (s = 0)
  float uiSwap = max(
    smoothstep(bandW * 0.24, -bandW * 0.24, s) * smoothstep(0.0, 0.06, tWave),
    smoothstep(0.60, 0.72, uProgress)
  );
  vec3 baseCol = mix(colFrom, colTo, uiSwap);

  // 6. Chromatic Dither Wave Band + Gather Halo + Continuous 1-Cell Perimeter Rim
  float waveDecay = 1.0 - smoothstep(0.52, 0.88, uProgress);
  float waveBand  = exp(-pow(s / (bandW * 0.58), 2.0))
                  * smoothstep(0.0, 0.07, tWave)
                  * waveDecay;
  float gatherHalo = exp(-max(sdBtnExact, 0.0) / (pitch * 7.5))
                   * sin(tGather * 3.14159265)
                   * (1.0 - smoothstep(0.0, 0.25, tWave))
                   * 0.78;

  // Perimeter rim: continuous 1-cell border ring + corner Bayer fade, decaying cleanly to 0 (zero snap!)
  float dInward = max(-sdRoundedBox(cellPx - 0.5 * uResolution, 0.5 * uResolution, uCardRadiusPx), 0.0);
  float rimReached = smoothstep(-bandW * 0.35, bandW * 0.55, R - dWave) * smoothstep(0.0, 0.06, tWave);
  float rimDecay = exp(-max(uProgress - 0.48, 0.0) * 3.2) * (1.0 - smoothstep(0.88, 0.985, uProgress));
  float outerBorder = step(dInward, pitch * 1.15) * 1.18;
  float innerCornerFade = exp(-dInward / (pitch * 4.8)) * 0.60;
  float rimBoost = (outerBorder + innerCornerFade) * rimReached * rimDecay;

  float energy = clamp(waveBand * 1.38 + gatherHalo + rimBoost, 0.0, 1.45);

  // Soft-threshold sub-cell LED square scaling aligned to [0, uFillRatio] (zero gutter bleed!)
  float cellScale = smoothstep(0.0, 0.14, energy - b);
  vec2  cellCenter = vec2(0.5 * uFillRatio);
  vec2  dCell = abs(cellF - cellCenter);
  float halfFill = 0.5 * uFillRatio * cellScale;
  float aa = min(0.35 / pitch, 0.05);
  float sqMask = (1.0 - smoothstep(halfFill - aa, halfFill + aa, max(dCell.x, dCell.y)))
               * step(0.02, cellScale);

  // Continuous multi-stop chromatic ramp: Lead (rampU=0, s>0) -> Trail (rampU=1, s<0)
  // Blend to spatial/angular rimRampU during settle so the perimeter shimmers multi-hue (e.g. Lagoon Iris->Aqua).
  float radialU = 0.5 - s / (bandW * 1.65);
  float waveRampU = clamp(radialU + (vTopUv.x - 0.5) * uLateralShift, 0.0, 1.0);
  float rimWeight = clamp(rimBoost / max(energy, 0.001), 0.0, 1.0) * smoothstep(0.35, 0.72, uProgress);
  float rimRampU = clamp(0.12 + 0.55 * vTopUv.x + 0.18 * sin(theta * 2.0 - uProgress * 3.0), 0.0, 1.0);
  float rampU = mix(waveRampU, rimRampU, rimWeight);
  vec3 waveCol = sampleRamp(rampU);

  // Desaturated hot highlight at peak crest core
  float coreHot = smoothstep(0.96, 1.38, energy);
  waveCol = mix(waveCol, uCoreLift, coreHot * 0.45);

  // Darken LED gutters inside active wave/rim region
  float waveCover = clamp(waveBand * 1.25 + rimBoost * 0.72 + gatherHalo * 0.45, 0.0, 1.0);
  vec3 darkGridBg = mix(baseCol, vec3(0.075), waveCover * 0.78);
  vec3 outCol = mix(darkGridBg, waveCol, sqMask * clamp(energy * 1.15, 0.0, 1.0));

  // Crisp post-refraction 1px dark-mode card hairline (matches semantic DOM border)
  float hairline = smoothstep(-1.4 * uDpr, -0.5 * uDpr, sdCard) * (1.0 - smoothstep(-0.2 * uDpr, 0.4 * uDpr, sdCard));
  outCol = mix(outCol, vec3(1.0), hairline * 0.06 * (1.0 - clamp(rimBoost, 0.0, 1.0)));

  fragColor = vec4(outCol * cardAlpha, cardAlpha);
}
`;

// ============================================================================
// WebGL2 Helper Utilities
// ============================================================================

interface GlResources {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  texA: WebGLTexture;
  texB: WebGLTexture;
  uniforms: {
    uTexFrom: WebGLUniformLocation | null;
    uTexTo: WebGLUniformLocation | null;
    uResolution: WebGLUniformLocation | null;
    uDpr: WebGLUniformLocation | null;
    uCellCssPx: WebGLUniformLocation | null;
    uFillRatio: WebGLUniformLocation | null;
    uCardRadiusPx: WebGLUniformLocation | null;
    uBtnCenterPx: WebGLUniformLocation | null;
    uBtnHalfPx: WebGLUniformLocation | null;
    uBtnRadiusPx: WebGLUniformLocation | null;
    uMaxWaveDistPx: WebGLUniformLocation | null;
    uWaveStart: WebGLUniformLocation | null;
    uWaveSpan: WebGLUniformLocation | null;
    uProgress: WebGLUniformLocation | null;
    uPalette: WebGLUniformLocation | null;
    uCoreLift: WebGLUniformLocation | null;
    uLateralShift: WebGLUniformLocation | null;
  };
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
  errors: string[]
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) {
    errors.push('Failed to allocate WebGLShader');
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
    errors.push(info);
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createGlTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

function uploadCanvasToTexture(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  source: HTMLCanvasElement
): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
}

function initGlResources(
  canvas: HTMLCanvasElement,
  errors: string[]
): GlResources | null {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, DITHER_WAVE_VERT_GLSL, errors);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, DITHER_WAVE_FRAG_GLSL, errors);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    errors.push(gl.getProgramInfoLog(program) ?? 'Unknown program link error');
    gl.deleteProgram(program);
    return null;
  }

  const texA = createGlTexture(gl);
  const texB = createGlTexture(gl);
  if (!texA || !texB) {
    gl.deleteProgram(program);
    return null;
  }

  const vao = gl.createVertexArray();
  return {
    gl,
    program,
    vao,
    texA,
    texB,
    uniforms: {
      uTexFrom: gl.getUniformLocation(program, 'uTexFrom'),
      uTexTo: gl.getUniformLocation(program, 'uTexTo'),
      uResolution: gl.getUniformLocation(program, 'uResolution'),
      uDpr: gl.getUniformLocation(program, 'uDpr'),
      uCellCssPx: gl.getUniformLocation(program, 'uCellCssPx'),
      uFillRatio: gl.getUniformLocation(program, 'uFillRatio'),
      uCardRadiusPx: gl.getUniformLocation(program, 'uCardRadiusPx'),
      uBtnCenterPx: gl.getUniformLocation(program, 'uBtnCenterPx'),
      uBtnHalfPx: gl.getUniformLocation(program, 'uBtnHalfPx'),
      uBtnRadiusPx: gl.getUniformLocation(program, 'uBtnRadiusPx'),
      uMaxWaveDistPx: gl.getUniformLocation(program, 'uMaxWaveDistPx'),
      uWaveStart: gl.getUniformLocation(program, 'uWaveStart'),
      uWaveSpan: gl.getUniformLocation(program, 'uWaveSpan'),
      uProgress: gl.getUniformLocation(program, 'uProgress'),
      uPalette: gl.getUniformLocation(program, 'uPalette[0]'),
      uCoreLift: gl.getUniformLocation(program, 'uCoreLift'),
      uLateralShift: gl.getUniformLocation(program, 'uLateralShift'),
    },
  };
}

// ============================================================================
// Canvas2D Fallback Renderer (64-Bucket Quantized Palette LUT, Zero Alloc Loop)
// ============================================================================

const LUT_SIZE = 64;

function buildPaletteLut(palette: WavePalette): {
  base: string[];
  hot: string[];
} {
  const base: string[] = new Array(LUT_SIZE);
  const hot: string[] = new Array(LUT_SIZE);
  const stops = palette.rgbStops;
  const lift = palette.coreLiftRgb;
  for (let i = 0; i < LUT_SIZE; i++) {
    const t = i / (LUT_SIZE - 1);
    const x = t * 4;
    const idx = Math.min(Math.floor(x), 3);
    const f = x - idx;
    const r = stops[idx][0] + (stops[idx + 1][0] - stops[idx][0]) * f;
    const g = stops[idx][1] + (stops[idx + 1][1] - stops[idx][1]) * f;
    const b = stops[idx][2] + (stops[idx + 1][2] - stops[idx][2]) * f;
    base[i] = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
    const hr = r + (lift[0] - r) * 0.45;
    const hg = g + (lift[1] - g) * 0.45;
    const hb = b + (lift[2] - b) * 0.45;
    hot[i] = `rgb(${Math.round(hr * 255)},${Math.round(hg * 255)},${Math.round(hb * 255)})`;
  }
  return { base, hot };
}

const PALETTE_LUTS: Record<WaveThemeId, { base: string[]; hot: string[] }> = {
  prism: buildPaletteLut(DITHER_PALETTES.prism),
  sunset: buildPaletteLut(DITHER_PALETTES.sunset),
  lagoon: buildPaletteLut(DITHER_PALETTES.lagoon),
};

// Reusable Canvas2D bucket buffers for zero per-frame allocations inside rAF
const C2D_BUCKETS: number[][] = Array.from({ length: LUT_SIZE * 2 }, () => []);
const C2D_DARK_CELLS: number[] = [];
const C2D_BTN_DISSOLVE_CELLS: number[] = [];

function renderCanvas2DFallback(
  ctx: CanvasRenderingContext2D,
  texFrom: HTMLCanvasElement,
  texTo: HTMLCanvasElement,
  spec: CardSpec,
  progress: number,
  dpr: number,
  cellCssPx: number,
  fillRatio: number
): void {
  const W = Math.round(spec.cssWidth * dpr);
  const H = Math.round(spec.cssHeight * dpr);
  const cardR = spec.cardRadius * dpr;
  const pitch = Math.max(2, Math.round(cellCssPx * dpr));

  const btnCx = (spec.btnRect.x + spec.btnRect.w * 0.5) * dpr;
  const btnCy = (spec.btnRect.y + spec.btnRect.h * 0.5) * dpr;
  const btnHx = spec.btnRect.w * 0.5 * dpr;
  const btnHy = spec.btnRect.h * 0.5 * dpr;
  const btnR = spec.btnRect.r * dpr;
  const maxDist = computeMaxWaveDist(spec.cssWidth, spec.cssHeight, spec.btnRect, dpr);

  const tGather = clamp((progress - 0.03) / 0.22, 0, 1);
  const tWave = clamp((progress - spec.waveStart) / Math.max(spec.waveSpan, 0.05), 0, 1);
  const eWave = 1 - Math.pow(1 - tWave, 2.25);
  const bandW = pitch * (18.0 + 4.5 * Math.sin(tWave * Math.PI));
  const R = eWave * (maxDist + bandW * 0.72);
  const pinchEnv = Math.sin(tGather * Math.PI) * (1 - smoothstep(0, 0.32, tWave));
  const waveDecay = 1 - smoothstep(0.52, 0.88, progress);
  const waveOn = smoothstep(0, 0.07, tWave);
  const gatherFactor = Math.sin(tGather * Math.PI) * (1 - smoothstep(0, 0.25, tWave)) * 0.78;
  const rimDecay =
    Math.exp(-Math.max(progress - 0.48, 0) * 3.2) *
    (1 - smoothstep(0.88, 0.985, progress));

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawRoundedRectPath(ctx, 0, 0, W, H, cardR);
  ctx.clip();

  // Base State A (subtle inward zoom during gather)
  if (pinchEnv > 0.01) {
    const sPinch = 1 - 0.025 * pinchEnv;
    ctx.save();
    ctx.translate(btnCx, btnCy);
    ctx.scale(sPinch, sPinch);
    ctx.translate(-btnCx, -btnCy);
    ctx.drawImage(texFrom, 0, 0, W, H);
    ctx.restore();
  } else {
    ctx.drawImage(texFrom, 0, 0, W, H);
  }

  // Reveal State B inside expanding pill SDF clip
  if (tWave > 0.01 || progress > 0.6) {
    ctx.save();
    const rx = btnHx * 0.46 + Math.max(R, 0);
    const ry = btnHy * 0.46 + Math.max(R, 0);
    const rr = btnR * 0.46 + Math.max(R, 0);
    drawRoundedRectPath(ctx, btnCx - rx, btnCy - ry, rx * 2, ry * 2, rr);
    ctx.clip();
    ctx.drawImage(texTo, 0, 0, W, H);
    ctx.restore();
  }

  // Card-local static 4x4 Bayer LED cell loop
  const cols = Math.ceil(W / pitch);
  const rows = Math.ceil(H / pitch);
  const pal = DITHER_PALETTES[spec.theme];
  const lut = PALETTE_LUTS[spec.theme];
  const centerOff = 0.5 * fillRatio * pitch;

  // Reset reusable bucketed rect buffers [x, y, side] per LUT index (zero per-frame alloc)
  for (let k = 0; k < C2D_BUCKETS.length; k++) C2D_BUCKETS[k].length = 0;
  C2D_DARK_CELLS.length = 0;
  C2D_BTN_DISSOLVE_CELLS.length = 0;
  const buckets = C2D_BUCKETS;
  const darkCells = C2D_DARK_CELLS;
  const btnDissolveCells = C2D_BTN_DISSOLVE_CELLS;

  for (let cy = 0; cy < rows; cy++) {
    const cellPy = (cy + 0.5) * pitch;
    const byRow = (cy & 3) * 4;
    for (let cx = 0; cx < cols; cx++) {
      const cellPx = (cx + 0.5) * pitch;
      const b = (BAYER_4X4[byRow + (cx & 3)] + 0.5) / 16;

      const sdBtn = sdRoundedBox(
        cellPx - btnCx,
        cellPy - btnCy,
        btnHx * 0.46,
        btnHy * 0.46,
        btnR * 0.46
      );
      const sdBtnExact = sdRoundedBox(
        cellPx - btnCx,
        cellPy - btnCy,
        btnHx,
        btnHy,
        btnR
      );
      const theta = Math.atan2(cellPy - btnCy, cellPx - btnCx);
      const wobble =
        pitch * 0.95 * Math.sin(3 * theta + progress * 8) * Math.sin(2 * theta - 1.1);
      const dWave = sdBtn + wobble;
      const s = dWave - R;

      // Phase 1 button Bayer dissolve (entire button pill until wave sweeps past)
      if (sdBtnExact <= pitch * 0.5 && tGather > 0 && tWave < 0.08) {
        const keepLevel = 1 - smoothstep(0.02, 0.94, tGather);
        if (keepLevel < b) {
          btnDissolveCells.push(cx * pitch, cy * pitch);
        }
      }

      const waveBand =
        Math.exp(-Math.pow(s / (bandW * 0.58), 2)) * waveOn * waveDecay;
      const gatherHalo =
        gatherFactor > 0.001
          ? Math.exp(-Math.max(sdBtnExact, 0) / (pitch * 7.5)) * gatherFactor
          : 0;
      const dInward = Math.max(
        -sdRoundedBox(cellPx - W * 0.5, cellPy - H * 0.5, W * 0.5, H * 0.5, cardR),
        0
      );
      const rimReached = smoothstep(-bandW * 0.35, bandW * 0.55, R - dWave) * waveOn;
      const rimBoost =
        ((dInward <= pitch * 1.15 ? 1.18 : 0) +
          Math.exp(-dInward / (pitch * 4.8)) * 0.6) *
        rimReached *
        rimDecay;

      const energy = clamp(waveBand * 1.38 + gatherHalo + rimBoost, 0, 1.45);
      if (energy < 0.025) continue;

      if (waveBand * 1.25 + rimBoost * 0.72 > 0.18) {
        darkCells.push(cx * pitch, cy * pitch);
      }

      const cellScale = smoothstep(0, 0.14, energy - b);
      if (cellScale <= 0.04) continue;

      const side = fillRatio * pitch * cellScale;
      const rx = cx * pitch + centerOff - side * 0.5;
      const ry = cy * pitch + centerOff - side * 0.5;
      const radialU = 0.5 - s / (bandW * 1.65);
      const uX = cellPx / W;
      const waveRampU = clamp(radialU + (uX - 0.5) * pal.lateralShift, 0, 1);
      const rimWeight =
        clamp(rimBoost / Math.max(energy, 0.001), 0, 1) *
        smoothstep(0.35, 0.72, progress);
      const rimRampU = clamp(
        0.12 + 0.55 * uX + 0.18 * Math.sin(theta * 2 - progress * 3),
        0,
        1
      );
      const rampU = waveRampU + (rimRampU - waveRampU) * rimWeight;
      const lutIdx = Math.min(LUT_SIZE - 1, Math.floor(rampU * (LUT_SIZE - 1)));
      const bucketKey = energy > 1.08 ? LUT_SIZE + lutIdx : lutIdx;
      buckets[bucketKey].push(rx, ry, side);
    }
  }

  // Draw dissolved button dark squares
  if (btnDissolveCells.length > 0) {
    ctx.fillStyle = DARK_UI_TOKENS.cardSurface;
    for (let i = 0; i < btnDissolveCells.length; i += 2) {
      ctx.fillRect(btnDissolveCells[i], btnDissolveCells[i + 1], pitch, pitch);
    }
  }

  // Darken LED gutters behind wave cells
  if (darkCells.length > 0) {
    ctx.fillStyle = 'rgba(19, 19, 19, 0.64)';
    for (let i = 0; i < darkCells.length; i += 2) {
      ctx.fillRect(darkCells[i], darkCells[i + 1], pitch, pitch);
    }
  }

  // Draw chromatic Bayer squares batched by palette bucket
  for (let k = 0; k < buckets.length; k++) {
    const arr = buckets[k];
    if (arr.length === 0) continue;
    ctx.fillStyle = k >= LUT_SIZE ? lut.hot[k - LUT_SIZE] : lut.base[k];
    for (let i = 0; i < arr.length; i += 3) {
      ctx.fillRect(arr[i], arr[i + 1], arr[i + 2], arr[i + 2]);
    }
  }

  // Crisp 1px inner border matching semantic DOM card edge
  drawRoundedRectPath(ctx, 0.5 * dpr, 0.5 * dpr, W - dpr, H - dpr, cardR - 0.5 * dpr);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = dpr;
  ctx.stroke();

  ctx.restore();
}

// ============================================================================
// Reusable DitherWaveSurface Component (Persistent WebGL2 + Canvas2D Layers)
// ============================================================================

export interface DitherWaveSurfaceProps {
  spec: CardSpec;
  renderer?: RendererMode;
  cellCssPx?: number;
  fillRatio?: number;
  renderState?: (
    ctx: CanvasRenderingContext2D,
    state: CardStateKey,
    dpr: number
  ) => void;
}

export const DitherWaveSurface = React.forwardRef<
  DitherWaveSurfaceHandle,
  DitherWaveSurfaceProps
>(function DitherWaveSurface(
  {
    spec,
    renderer = 'webgl2',
    cellCssPx = DEFAULT_CELL_CSS_PX,
    fillRatio = DEFAULT_FILL_RATIO,
    renderState,
  },
  ref
) {
  // Dual persistent <canvas> nodes: HTMLCanvasElement permanently locks its first context type,
  // so keeping both mounted avoids getContext('2d')===null on runtime webgl2<->canvas2d toggles
  // while preserving the WebGL2 canvas across webglcontextlost / webglcontextrestored events.
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const c2dCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const glResRef = useRef<GlResources | null>(null);
  const c2dCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const offscreenARef = useRef<HTMLCanvasElement | null>(null);
  const offscreenBRef = useRef<HTMLCanvasElement | null>(null);
  const contextLostRef = useRef(false);
  const metricsRef = useRef<SurfaceMetrics>({
    activeRenderer: renderer,
    requestedRenderer: renderer,
    dpr: 1,
    pitchPhysPx: cellCssPx,
    backingWidth: spec.cssWidth,
    backingHeight: spec.cssHeight,
    webglErrors: [],
    contextLostCount: 0,
    lastDrawMs: 0,
  });

  const paletteFlat = useMemo(() => {
    const stops = DITHER_PALETTES[spec.theme].rgbStops;
    return new Float32Array([
      stops[0][0], stops[0][1], stops[0][2],
      stops[1][0], stops[1][1], stops[1][2],
      stops[2][0], stops[2][1], stops[2][2],
      stops[3][0], stops[3][1], stops[3][2],
      stops[4][0], stops[4][1], stops[4][2],
    ]);
  }, [spec.theme]);

  const rebuildTextures = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const backingW = Math.round(spec.cssWidth * dpr);
    const backingH = Math.round(spec.cssHeight * dpr);

    metricsRef.current.dpr = dpr;
    metricsRef.current.pitchPhysPx = Math.max(2, Math.round(cellCssPx * dpr));
    metricsRef.current.backingWidth = backingW;
    metricsRef.current.backingHeight = backingH;

    if (!offscreenARef.current) offscreenARef.current = document.createElement('canvas');
    if (!offscreenBRef.current) offscreenBRef.current = document.createElement('canvas');

    const canvasA = offscreenARef.current;
    const canvasB = offscreenBRef.current;
    canvasA.width = backingW;
    canvasA.height = backingH;
    canvasB.width = backingW;
    canvasB.height = backingH;

    const ctxA = canvasA.getContext('2d');
    const ctxB = canvasB.getContext('2d');
    const drawer =
      renderState ??
      ((ctx: CanvasRenderingContext2D, st: CardStateKey, d: number) =>
        renderCardCanvasState(ctx, spec.id, st, d));

    if (ctxA) drawer(ctxA, 'A', dpr);
    if (ctxB) drawer(ctxB, 'B', dpr);

    const glCanvas = glCanvasRef.current;
    if (glCanvas && (glCanvas.width !== backingW || glCanvas.height !== backingH)) {
      glCanvas.width = backingW;
      glCanvas.height = backingH;
    }
    const c2dCanvas = c2dCanvasRef.current;
    if (c2dCanvas && (c2dCanvas.width !== backingW || c2dCanvas.height !== backingH)) {
      c2dCanvas.width = backingW;
      c2dCanvas.height = backingH;
    }

    const res = glResRef.current;
    if (res && !contextLostRef.current) {
      uploadCanvasToTexture(res.gl, res.texA, canvasA);
      uploadCanvasToTexture(res.gl, res.texB, canvasB);
    }
  }, [cellCssPx, renderState, spec.cssHeight, spec.cssWidth, spec.id]);

  // Initialize persistent WebGL2 & Canvas2D contexts + webglcontextlost/restored handlers
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const glCanvas = glCanvasRef.current;
    const c2dCanvas = c2dCanvasRef.current;
    if (!glCanvas || !c2dCanvas) return;

    c2dCtxRef.current = c2dCanvas.getContext('2d');

    const setupGl = () => {
      const res = initGlResources(glCanvas, metricsRef.current.webglErrors);
      glResRef.current = res;
      if (res && offscreenARef.current && offscreenBRef.current) {
        uploadCanvasToTexture(res.gl, res.texA, offscreenARef.current);
        uploadCanvasToTexture(res.gl, res.texB, offscreenBRef.current);
      }
    };

    rebuildTextures();
    setupGl();

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLostRef.current = true;
      metricsRef.current.contextLostCount += 1;
    };
    const onContextRestored = () => {
      contextLostRef.current = false;
      setupGl();
      rebuildTextures();
    };

    glCanvas.addEventListener('webglcontextlost', onContextLost, false);
    glCanvas.addEventListener('webglcontextrestored', onContextRestored, false);

    return () => {
      glCanvas.removeEventListener('webglcontextlost', onContextLost);
      glCanvas.removeEventListener('webglcontextrestored', onContextRestored);
      const res = glResRef.current;
      if (res) {
        res.gl.deleteTexture(res.texA);
        res.gl.deleteTexture(res.texB);
        res.gl.deleteProgram(res.program);
        if (res.vao) res.gl.deleteVertexArray(res.vao);
        glResRef.current = null;
      }
    };
  }, [rebuildTextures]);

  const setVisible = useCallback((opacity: number) => {
    const wrap = wrapperRef.current;
    if (!wrap) return;
    wrap.style.opacity = opacity <= 0.001 ? '0' : String(clamp(opacity, 0, 1));
  }, []);

  const drawFrame = useCallback(
    (
      progress: number,
      direction: TransitionDirection,
      rendererOverride?: RendererMode
    ): number => {
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      const requested = rendererOverride ?? renderer;
      metricsRef.current.requestedRenderer = requested;

      const dpr = Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        MAX_DPR
      );
      if (dpr !== metricsRef.current.dpr) {
        rebuildTextures();
      }

      const glCanvas = glCanvasRef.current;
      const c2dCanvas = c2dCanvasRef.current;
      const canvasA = offscreenARef.current;
      const canvasB = offscreenBRef.current;
      if (!glCanvas || !c2dCanvas || !canvasA || !canvasB) return 0;

      const useWebGL2 =
        requested === 'webgl2' &&
        glResRef.current !== null &&
        !contextLostRef.current;

      metricsRef.current.activeRenderer = useWebGL2 ? 'webgl2' : 'canvas2d';
      glCanvas.style.display = useWebGL2 ? 'block' : 'none';
      c2dCanvas.style.display = useWebGL2 ? 'none' : 'block';

      if (useWebGL2 && glResRef.current) {
        const { gl, program, vao, texA, texB, uniforms } = glResRef.current;
        const W = glCanvas.width;
        const H = glCanvas.height;
        const pal = DITHER_PALETTES[spec.theme];

        gl.viewport(0, 0, W, H);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        if (vao) gl.bindVertexArray(vao);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, direction === 'AtoB' ? texA : texB);
        gl.uniform1i(uniforms.uTexFrom, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, direction === 'AtoB' ? texB : texA);
        gl.uniform1i(uniforms.uTexTo, 1);

        gl.uniform2f(uniforms.uResolution, W, H);
        gl.uniform1f(uniforms.uDpr, dpr);
        gl.uniform1f(uniforms.uCellCssPx, cellCssPx);
        gl.uniform1f(uniforms.uFillRatio, fillRatio);
        gl.uniform1f(uniforms.uCardRadiusPx, spec.cardRadius * dpr);
        gl.uniform2f(
          uniforms.uBtnCenterPx,
          (spec.btnRect.x + spec.btnRect.w * 0.5) * dpr,
          (spec.btnRect.y + spec.btnRect.h * 0.5) * dpr
        );
        gl.uniform2f(
          uniforms.uBtnHalfPx,
          spec.btnRect.w * 0.5 * dpr,
          spec.btnRect.h * 0.5 * dpr
        );
        gl.uniform1f(uniforms.uBtnRadiusPx, spec.btnRect.r * dpr);
        gl.uniform1f(
          uniforms.uMaxWaveDistPx,
          computeMaxWaveDist(spec.cssWidth, spec.cssHeight, spec.btnRect, dpr)
        );
        gl.uniform1f(uniforms.uWaveStart, spec.waveStart);
        gl.uniform1f(uniforms.uWaveSpan, spec.waveSpan);
        gl.uniform1f(uniforms.uProgress, clamp(progress, 0, 1));
        gl.uniform3fv(uniforms.uPalette, paletteFlat);
        gl.uniform3f(
          uniforms.uCoreLift,
          pal.coreLiftRgb[0],
          pal.coreLiftRgb[1],
          pal.coreLiftRgb[2]
        );
        gl.uniform1f(uniforms.uLateralShift, pal.lateralShift);

        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (c2dCtxRef.current) {
        renderCanvas2DFallback(
          c2dCtxRef.current,
          direction === 'AtoB' ? canvasA : canvasB,
          direction === 'AtoB' ? canvasB : canvasA,
          spec,
          clamp(progress, 0, 1),
          dpr,
          cellCssPx,
          fillRatio
        );
      }

      const elapsed =
        typeof performance !== 'undefined' ? performance.now() - t0 : 0;
      metricsRef.current.lastDrawMs = elapsed;
      return elapsed;
    },
    [cellCssPx, fillRatio, paletteFlat, rebuildTextures, renderer, spec]
  );

  useImperativeHandle(
    ref,
    () => ({
      drawFrame,
      setVisible,
      getMetrics: () => ({ ...metricsRef.current }),
      rebuildTextures,
    }),
    [drawFrame, rebuildTextures, setVisible]
  );

  const canvasStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    display: 'block',
    borderRadius: `${spec.cardRadius}px`,
    pointerEvents: 'none',
  };

  return (
    <div
      ref={wrapperRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        opacity: 0,
        pointerEvents: 'none',
        borderRadius: `${spec.cardRadius}px`,
        zIndex: 4,
      }}
    >
      <canvas
        ref={glCanvasRef}
        aria-hidden="true"
        width={spec.cssWidth}
        height={spec.cssHeight}
        style={canvasStyle}
      />
      <canvas
        ref={c2dCanvasRef}
        aria-hidden="true"
        width={spec.cssWidth}
        height={spec.cssHeight}
        style={{ ...canvasStyle, display: 'none' }}
      />
    </div>
  );
});

// ============================================================================
// Semantic DOM Views for All 3 Cards (Accessible, Crisp Native Rest State)
// ============================================================================

function DotMatrixSvg({
  text,
  cell = 4,
  color = '#FFFFFF',
  label,
}: {
  text: string;
  cell?: number;
  color?: string;
  label: string;
}) {
  const rects: React.ReactElement[] = [];
  let colOffset = 0;
  for (let i = 0; i < text.length; i++) {
    const glyph = PIXEL_FONT_5X7[text[i]];
    if (!glyph) continue;
    for (let r = 0; r < glyph.length; r++) {
      for (let c = 0; c < glyph[r].length; c++) {
        if (glyph[r][c] === '1') {
          rects.push(
            <rect
              key={`${i}-${r}-${c}`}
              x={(colOffset + c) * cell}
              y={r * cell}
              width={3}
              height={3}
              fill={color}
            />
          );
        }
      }
    }
    colOffset += glyph[0].length + 1;
  }
  const totalW = Math.max(colOffset - 1, 1) * cell;
  return (
    <svg
      role="img"
      aria-label={label}
      width={totalW}
      height={7 * cell}
      viewBox={`0 0 ${totalW} ${7 * cell}`}
      style={{ display: 'block', flexShrink: 0 }}
    >
      {rects}
    </svg>
  );
}

function AvatarSvg({
  avatar,
  liveDot,
  marginLeft,
}: {
  avatar: AvatarPalette;
  liveDot: boolean;
  marginLeft: number;
}) {
  const gradId = useId();
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'relative',
        width: 34,
        height: 34,
        marginLeft,
        borderRadius: '50%',
        border: `2px solid ${DARK_UI_TOKENS.cardSurface}`,
        overflow: 'visible',
        flexShrink: 0,
      }}
    >
      <svg width={30} height={30} viewBox="0 0 34 34" style={{ borderRadius: '50%', display: 'block' }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={avatar.bgTop} />
            <stop offset="100%" stopColor={avatar.bgBot} />
          </linearGradient>
        </defs>
        <rect width="34" height="34" fill={`url(#${gradId})`} />
        <ellipse cx="17" cy="32" rx="12" ry="9" fill={avatar.shirt} />
        <circle cx="17" cy="14" r="7.5" fill={avatar.hair} />
        <ellipse cx="17" cy="15.5" rx="5.8" ry="6.5" fill={avatar.skin} />
        <path d="M11 14 A6 6 0 0 1 23 14 Z" fill={avatar.hair} />
        <circle cx="15" cy="15.5" r="0.8" fill="#1B1B22" />
        <circle cx="19" cy="15.5" r="0.8" fill="#1B1B22" />
      </svg>
      {liveDot ? (
        <span
          style={{
            position: 'absolute',
            right: -1,
            bottom: -1,
            width: 9,
            height: 9,
            borderRadius: '50%',
            background: DARK_UI_TOKENS.liveGreen,
            border: `1.5px solid ${DARK_UI_TOKENS.cardSurface}`,
          }}
        />
      ) : null}
    </div>
  );
}

function getAnnouncement(preset: CardPresetId, state: CardStateKey): string {
  if (preset === 'boarding-pass') {
    return state === 'B'
      ? 'Boarding Pass: Checked in for flight JL 001 from SFO to NRT. Boarding at 11:10, Gate G12, Seat 14A, Group 2.'
      : 'Boarding Pass: Flight JL 001 from SFO to NRT departs at 11:45. Ready to check in.';
  }
  if (preset === 'deploy') {
    return state === 'B'
      ? 'Deploy: Release 2.5.0 is now live in production for 100% of users. Deployment took 38 seconds.'
      : 'Deploy: Release 2.5.0 for nova-edge is ready to deploy with 24 of 24 checks passed.';
  }
  return state === 'B'
    ? "Join Call: You're in Design review. 4 participants on the call."
    : 'Join Call: Left Design review. Maya, Liam and Kai are waiting.';
}

// ============================================================================
// DitherWaveCard Interactive Component (Zero 60Hz setState Churn)
// ============================================================================

export interface DitherWaveCardProps {
  preset: CardPresetId;
  renderer?: RendererMode;
  reducedMotion?: boolean;
  cellCssPx?: number;
  initialState?: CardStateKey;
  onStateChange?: (preset: CardPresetId, state: CardStateKey) => void;
}

export const DitherWaveCard: React.FC<DitherWaveCardProps> = ({
  preset,
  renderer = 'webgl2',
  reducedMotion: reducedMotionProp,
  cellCssPx = DEFAULT_CELL_CSS_PX,
  initialState = 'A',
  onStateChange,
}) => {
  const spec = useMemo(
    () => CARD_SPECS.find((c) => c.id === preset) ?? CARD_SPECS[0],
    [preset]
  );
  const [domState, setDomState] = useState<CardStateKey>(initialState);
  const [liveMessage, setLiveMessage] = useState('');
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);

  const reducedMotion = reducedMotionProp ?? systemReducedMotion;
  const rendererRef = useRef<RendererMode>(renderer);
  rendererRef.current = renderer;
  const shellRef = useRef<HTMLElement | null>(null);
  const surfaceRef = useRef<DitherWaveSurfaceHandle | null>(null);
  const rafRef = useRef<number>(0);
  const animRef = useRef<{
    active: boolean;
    startMs: number;
    direction: TransitionDirection;
    swappedDom: boolean;
    targetState: CardStateKey;
  }>({
    active: false,
    startMs: 0,
    direction: 'AtoB',
    swappedDom: false,
    targetState: initialState,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setSystemReducedMotion(mq.matches);
    const handler = (ev: MediaQueryListEvent) => setSystemReducedMotion(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const triggerToggle = useCallback(() => {
    const currentTarget = animRef.current.active
      ? animRef.current.targetState
      : domState;
    const nextState: CardStateKey = currentTarget === 'A' ? 'B' : 'A';
    const direction: TransitionDirection = nextState === 'B' ? 'AtoB' : 'BtoA';

    if (reducedMotion) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      animRef.current.active = false;
      animRef.current.targetState = nextState;
      surfaceRef.current?.setVisible(0);
      if (shellRef.current) {
        shellRef.current.style.transform = '';
        shellRef.current.style.boxShadow = '';
      }
      setDomState(nextState);
      setLiveMessage(getAnnouncement(preset, nextState));
      onStateChange?.(preset, nextState);
      return;
    }

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    animRef.current = {
      active: true,
      startMs: performance.now(),
      direction,
      swappedDom: false,
      targetState: nextState,
    };

    const tick = (now: number) => {
      const state = animRef.current;
      if (!state.active) return;

      const elapsedSec = (now - state.startMs) / 1000;
      const progress = clamp(elapsedSec / spec.durationSec, 0, 1);

      // Update press-in scale & subtle outer dark-mode halo via DOM ref (zero React setState)
      const shell = shellRef.current;
      if (shell) {
        const scale = computePressScale(progress, false);
        shell.style.transform = scale < 0.9999 ? `scale(${scale.toFixed(5)})` : '';
        const phaseInfo = evaluateWavePhaseParams(progress, spec, cellCssPx, 1);
        if (phaseInfo.haloAlpha > 0.005) {
          const [hr, hg, hb] = spec.haloRgb;
          shell.style.boxShadow = `0 0 14px rgba(${hr},${hg},${hb},${phaseInfo.haloAlpha.toFixed(3)})`;
        } else {
          shell.style.boxShadow = '';
        }
      }

      // Draw frame onto persistent WebGL2 or Canvas2D surface
      const surface = surfaceRef.current;
      if (surface) {
        surface.drawFrame(progress, state.direction, rendererRef.current);
        const fadeIn = smoothstep(0.0, 0.02, progress);
        const fadeOut = 1 - smoothstep(0.955, 1.0, progress);
        surface.setVisible(fadeIn * fadeOut);
      }

      // Swap underlying DOM silently behind the opaque wave canvas at midpoint
      if (!state.swappedDom && progress >= 0.52) {
        state.swappedDom = true;
        setDomState(state.targetState);
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        state.active = false;
        if (shell) {
          shell.style.transform = '';
          shell.style.boxShadow = '';
        }
        surface?.setVisible(0);
        if (!state.swappedDom) {
          setDomState(state.targetState);
        }
        setLiveMessage(getAnnouncement(preset, state.targetState));
        onStateChange?.(preset, state.targetState);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [cellCssPx, domState, onStateChange, preset, reducedMotion, renderer, spec]);

  const btnOrigin = `${spec.btnRect.x + spec.btnRect.w * 0.5}px ${spec.btnRect.y + spec.btnRect.h * 0.5}px`;
  const isB = domState === 'B';

  const ctaStyle: React.CSSProperties = {
    position: 'absolute',
    left: spec.btnRect.x,
    top: spec.btnRect.y,
    width: spec.btnRect.w,
    minHeight: spec.btnRect.h,
    borderRadius: spec.btnRect.r,
    border: 'none',
    backgroundColor: isB
      ? DARK_UI_TOKENS.ctaSecondaryBg
      : DARK_UI_TOKENS.ctaPrimaryBg,
    color: isB
      ? DARK_UI_TOKENS.ctaSecondaryText
      : DARK_UI_TOKENS.ctaPrimaryText,
    fontWeight: 600,
    fontSize: preset === 'join-call' ? 14.5 : 15,
    fontFamily: 'inherit',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'background-color 180ms ease, color 180ms ease',
    zIndex: 2,
  };

  return (
    <article
      ref={shellRef}
      data-card-preset={preset}
      data-card-state={domState}
      style={{
        position: 'relative',
        width: spec.cssWidth,
        height: spec.cssHeight,
        borderRadius: spec.cardRadius,
        backgroundColor: DARK_UI_TOKENS.cardSurface,
        color: DARK_UI_TOKENS.textPrimary,
        colorScheme: 'only dark',
        boxSizing: 'border-box',
        border: '1px solid rgba(255,255,255,0.06)',
        transformOrigin: btnOrigin,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif',
        userSelect: 'none',
      }}
    >
      {/* Semantic DOM Layer (clean opacity fade under reduced motion) */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          zIndex: 1,
          transition: reducedMotion ? 'opacity 180ms ease' : undefined,
        }}
      >
        {preset === 'boarding-pass' ? (
          <>
            <div
              style={{
                position: 'absolute',
                top: 28,
                left: 0,
                right: 0,
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              {isB ? (
                <svg
                  aria-hidden="true"
                  width={44}
                  height={44}
                  viewBox="0 0 44 44"
                >
                  {CHECKMARK_BADGE_11X11.flatMap((row, r) =>
                    row.split('').map((ch, c) =>
                      ch === '1' ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c * 4}
                          y={r * 4}
                          width={3}
                          height={3}
                          fill={DARK_UI_TOKENS.liveGreen}
                        />
                      ) : null
                    )
                  )}
                </svg>
              ) : (
                <svg aria-hidden="true" width={44} height={44} viewBox="-22 -22 44 44">
                  <path
                    d="M0 -20 L3.5 -13 L3.5 -4 L20 5 L20 10 L3.5 5.5 L3.5 14 L9 18 L9 21.5 L0 19 L-9 21.5 L-9 18 L-3.5 14 L-3.5 5.5 L-20 10 L-20 5 L-3.5 -4 L-3.5 -13 Z"
                    fill="#FFFFFF"
                  />
                </svg>
              )}
            </div>

            <h2
              style={{
                position: 'absolute',
                top: 81,
                left: 0,
                right: 0,
                margin: 0,
                textAlign: 'center',
                fontSize: 13.5,
                fontWeight: 500,
                color: DARK_UI_TOKENS.textMuted,
              }}
            >
              {isB ? 'Boarding pass · Alex Chen' : 'JL 001 · SFO \u2192 NRT'}
            </h2>

            <div
              style={{
                position: 'absolute',
                top: 110,
                left: 0,
                right: 0,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                gap: 10,
              }}
            >
              <DotMatrixSvg
                text={isB ? '11:10' : '11:45'}
                label={isB ? '11:10 boarding' : '11:45 departs'}
              />
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 500,
                  color: DARK_UI_TOKENS.textMuted,
                  lineHeight: 1.15,
                }}
              >
                {isB ? 'boarding' : 'departs'}
              </span>
            </div>

            <div
              style={{
                position: 'absolute',
                left: 28,
                top: 160,
                width: spec.cssWidth - 56,
                height: 140,
                borderRadius: 14,
                backgroundColor: DARK_UI_TOKENS.insetSurface,
                padding: isB ? '12px 16px' : '0 16px',
                boxSizing: 'border-box',
              }}
            >
              {isB ? (
                <>
                  <div
                    style={{
                      position: 'absolute',
                      top: 14,
                      left: 16,
                      right: 16,
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 1fr',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12.5, lineHeight: '16px', color: DARK_UI_TOKENS.textMuted }}>Gate</div>
                      <div style={{ fontSize: 15.5, lineHeight: '20px', fontWeight: 600, marginTop: 4 }}>G12</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 12.5, lineHeight: '16px', color: DARK_UI_TOKENS.textMuted }}>Seat</div>
                      <div style={{ fontSize: 15.5, lineHeight: '20px', fontWeight: 600, marginTop: 4 }}>14A</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 12.5, lineHeight: '16px', color: DARK_UI_TOKENS.textMuted }}>Group</div>
                      <div style={{ fontSize: 15.5, lineHeight: '20px', fontWeight: 600, marginTop: 4 }}>2</div>
                    </div>
                  </div>
                  <svg
                    role="img"
                    aria-label="Boarding pass barcode"
                    width={240}
                    height={48}
                    viewBox="0 0 240 48"
                    style={{ position: 'absolute', top: 72, left: 28, display: 'block' }}
                  >
                    {BARCODE_ROWS.flatMap((row, r) =>
                      row.split('').map((ch, c) =>
                        ch === '1' ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c * 4}
                            y={r * 4}
                            width={3}
                            height={3}
                            fill="#F5F5F5"
                          />
                        ) : null
                      )
                    )}
                  </svg>
                </>
              ) : (
                [
                  ['Passenger', 'Alex Chen'],
                  ['Seat', '14A · Window'],
                  ['Bags', '1 cabin · 1 checked'],
                ].map(([k, v], idx) => (
                  <div
                    key={k}
                    style={{
                      height: 46.6,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 14,
                      fontWeight: 500,
                      borderTop:
                        idx > 0 ? `1px solid ${DARK_UI_TOKENS.insetHairline}` : 'none',
                    }}
                  >
                    <span style={{ color: DARK_UI_TOKENS.textMuted }}>{k}</span>
                    <span>{v}</span>
                  </div>
                ))
              )}
            </div>

            <button type="button" aria-pressed={isB} onClick={triggerToggle} style={ctaStyle}>
              {isB ? 'Checked In' : 'Check In'}
            </button>
          </>
        ) : preset === 'deploy' ? (
          <>
            <div
              style={{
                position: 'absolute',
                top: 24,
                left: 24,
                right: 24,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontSize: 16,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                {isB ? (
                  <svg aria-hidden="true" width={15} height={15} viewBox="0 0 15 15">
                    {SPARKLE_5X5.flatMap((row, r) =>
                      row.split('').map((ch, c) =>
                        ch === '1' ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c * 3}
                            y={r * 3}
                            width={2.2}
                            height={2.2}
                            fill={DARK_UI_TOKENS.liveGreen}
                          />
                        ) : null
                      )
                    )}
                  </svg>
                ) : null}
                <span>{isB ? 'Live in production' : 'Deploy to production'}</span>
              </h2>
              <span style={{ fontSize: 14, color: DARK_UI_TOKENS.textMuted }}>
                {isB ? 'Took 38 s' : 'nova-edge'}
              </span>
            </div>

            <div
              style={{
                position: 'absolute',
                top: 72,
                left: 0,
                right: 0,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                gap: 10,
              }}
            >
              <DotMatrixSvg
                text="2.5.0"
                label={isB ? 'Version 2.5.0 is live' : 'Version 2.5.0 new release'}
              />
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 500,
                  color: DARK_UI_TOKENS.textMuted,
                  lineHeight: 1.15,
                }}
              >
                {isB ? 'is live' : 'new release'}
              </span>
            </div>

            <div
              style={{
                position: 'absolute',
                left: 24,
                top: 120,
                width: spec.cssWidth - 48,
                height: 94,
                borderRadius: 14,
                backgroundColor: DARK_UI_TOKENS.insetSurface,
                padding: '0 16px',
                boxSizing: 'border-box',
              }}
            >
              {(isB
                ? [
                    ['Users on it', '100%'],
                    ['Rollback', '2.4.3, one click'],
                  ]
                : [
                    ['Changes', '12 commits from main'],
                    ['Checks', '24 of 24 passed'],
                  ]
              ).map(([k, v], idx) => (
                <div
                  key={k}
                  style={{
                    height: 47,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 14,
                    fontWeight: 500,
                    borderTop:
                      idx > 0 ? `1px solid ${DARK_UI_TOKENS.insetHairline}` : 'none',
                  }}
                >
                  <span style={{ color: DARK_UI_TOKENS.textMuted }}>{k}</span>
                  <span>{v}</span>
                </div>
              ))}
            </div>

            <button type="button" aria-pressed={isB} onClick={triggerToggle} style={ctaStyle}>
              {isB ? 'Deployed' : 'Deploy'}
            </button>
          </>
        ) : (
          <>
            <div
              style={{
                position: 'absolute',
                left: 18,
                top: 0,
                bottom: 0,
                display: 'flex',
                alignItems: 'center',
              }}
            >
              {CALL_AVATARS.slice(0, isB ? 4 : 3).map((av, idx) => (
                <AvatarSvg
                  key={av.name}
                  avatar={av}
                  liveDot={isB && idx === 3}
                  marginLeft={idx === 0 ? 0 : -10}
                />
              ))}
            </div>

            <div
              style={{
                position: 'absolute',
                left: isB ? 140 : 116,
                top: 0,
                bottom: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: 2,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                {isB ? "You're in" : 'Design review'}
              </h2>
              <span style={{ fontSize: 13, color: DARK_UI_TOKENS.textMuted }}>
                {isB ? '4 on the call · 00:12' : 'Maya, Liam and Kai waiting'}
              </span>
            </div>

            <button type="button" aria-pressed={isB} onClick={triggerToggle} style={ctaStyle}>
              {isB ? 'Leave' : 'Join Call'}
            </button>
          </>
        )}
      </div>

      {/* Persistent WebGL2 + Canvas2D Shader Overlay */}
      <DitherWaveSurface
        ref={surfaceRef}
        spec={spec}
        renderer={renderer}
        cellCssPx={cellCssPx}
      />

      {/* WAI-ARIA polite live announcement */}
      <div
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clipPath: 'inset(50%)',
          whiteSpace: 'nowrap',
        }}
      >
        {liveMessage}
      </div>
    </article>
  );
};

// ============================================================================
// 3-Card Bento Showcase Layout Component
// ============================================================================

export interface DitherWaveShowcaseProps {
  renderer?: RendererMode;
  reducedMotion?: boolean;
  cellCssPx?: number;
}

export const DitherWaveShowcase: React.FC<DitherWaveShowcaseProps> = ({
  renderer = 'webgl2',
  reducedMotion,
  cellCssPx = DEFAULT_CELL_CSS_PX,
}) => {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '352px 460px',
        gap: 20,
        alignItems: 'start',
        backgroundColor: DARK_UI_TOKENS.backdrop,
        colorScheme: 'only dark',
        padding: 24,
      }}
    >
      <DitherWaveCard
        preset="boarding-pass"
        renderer={renderer}
        reducedMotion={reducedMotion}
        cellCssPx={cellCssPx}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <DitherWaveCard
          preset="deploy"
          renderer={renderer}
          reducedMotion={reducedMotion}
          cellCssPx={cellCssPx}
        />
        <DitherWaveCard
          preset="join-call"
          renderer={renderer}
          reducedMotion={reducedMotion}
          cellCssPx={cellCssPx}
        />
      </div>
    </div>
  );
};

export default DitherWaveCard;
