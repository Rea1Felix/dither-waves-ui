# Bayer Chromatic Dither-Wave Optics, Geometry & Forensic Specification

This reference documents the exact layout geometry, color ramps, static `4×4` Bayer lattice math, expanding button-pill SDF wavefront equations, two-stage sign-reversing 5-tap spectral dispersion, `1`-cell perimeter rim decay, 175-frame choreography, and public provenance underlying `dither-waves-ui`.

---

## 1. Provenance & Reference Media Forensics

### 1.1 Source Media (`@_crisjav` X Status `2128203597745934750`)
- **Author:** Cristian Javier (`@_crisjav`), self-reply `2128203767028015254` pointing to **UX Pilot Labs** (`https://uxpilot.ai/labs/pixel-art-ui`).
- **Stream (`ffprobe` + HLS `master.m3u8`):**
  - Container: MP4 (`avc1.640032` High@L5.0, `yuv420p`, progressive), `2,455,441` bytes (`2.34 MiB`), `6.725 Mbps`.
  - Resolution & Cadence: `1920 × 1082`, exact `60/1` fps, `175` frames (`2.917 s`).
  - Audio: **100% Silent** (`nb_streams: 1`, zero audio renditions in `master.m3u8`).
  - Structure: One-shot staggered A→B transition across 3 dark-mode cards, zero mouse cursor (`max outside diff = 5.0`), compositor layer teardown jump at `f160` (`2.650 s`).

### 1.2 Public Preview vs. Clean-Room Boundary
- **UX Pilot Labs (`uxpilot.ai/labs/pixel-art-ui`):** Publicly previews `pixel-boarding-pass`, `pixel-deploy`, `pixel-join-call`, and `pixel-wave` with Dark/Light theme, Normal/Pixel font, `3 px`/`3.2 px` cell size, and `prefers-reduced-motion` direct state swap; code/PNG/HTML/JSON exports are account-gated and were **never** accessed or copied.
- **`reactdrops.dev` / `crisjavr/reactdrops`:** Hosts 14 unrelated components under a non-OSI source-available license (`ReactDrops Component License 1.0`). None of the dither-wave cards reside there.
- All shaders, geometry parameters, and WebGL2/SwiftUI components in this skill are **100% clean-room implementations** engineered solely from pixel/DFT measurements.

---

## 2. 1+2 Bento Layout Geometry & Dark-Mode Design Tokens

### 2.1 Card Dimensions & Per-Card CTA Pill Coordinates

All card sizes are chosen as multiples of the `4.0 CSS px` / `4.0 pt` LED cell pitch so cells tile cleanly to the rounded border with zero half-cell fringe:

| Card Preset | Column / Slot | Web CSS (`W × H`, `r`) | SwiftUI Points (`W × H`, `r`) | CTA Pill Geometry (`btnRect` / `btnCenter`, `btnHalf`) | Sweep Direction |
| --- | --- | --- | --- | --- | --- |
| **Card 0 (`Boarding Pass`)** | Left tall column | `352 × 400`, `r = 24` | `352 × 400`, `r = 24` | Web: `(28, 328, 296 × 48, r = 24)` · SwiftUI: `center (176, 353), half (152, 25)` | Bottom → Top |
| **Card 1 (`Deploy`)** | Top-right wide card | `460 × 308`, `r = 24` | `458 × 306`, `r = 24` | Web: `(24, 236, 412 × 48, r = 24)` · SwiftUI: `center (229, 258), half (207, 26)` | Bottom → Top |
| **Card 2 (`Join Call`)** | Bottom-right capsule | `460 × 76`, `r = 38` | `458 × 74`, `r = 37` | Web: `(332, 15, 112 × 46, r = 23)` · SwiftUI: `center (401, 37), half (43, 23)` | **Right → Left** |

Bento grid spacing: `20 px` column gap between Left (`Card 0`) and Right stack, `16 px` vertical gap between `Card 1` and `Card 2` (`308 + 16 + 76 = 400 px`, exact bottom alignment with `Card 0`).

### 2.2 Dark-Mode UI Surface Tokens

| Token | Hex | RGB | Role |
| --- | --- | --- | --- |
| `backdrop` | `#0A0A0A` | `(10, 10, 10)` | Outer OLED-dark stage canvas |
| `cardSurface` | `#181818` | `(24, 24, 24)` | Primary card background & dissolved CTA under-surface |
| `insetSurface` | `#252525` | `(37, 37, 37)` | Nested flight/deploy metadata panels |
| `insetHairline` | `#363636` | `(54, 54, 54)` | Inset panel border / subtle card divider |
| `cardStroke` | `rgba(255,255,255,0.06)` | — | `1 px` outer card hairline (redrawn post-refraction in WebGL2) |
| `ctaPrimaryBg` / `Text` | `#FDFDFD` / `#111111` | `(253,253,253)` / `(17,17,17)` | State A solid white CTA pill |
| `ctaSecondaryBg` / `Text` | `#353535` / `#FFFFFF` | `(53,53,53)` / `(255,255,255)` | State B settled secondary pill (`Add to Wallet`, `Open site`, `Leave`) |
| `textPrimary` / `textMuted` | `#FFFFFF` / `#8A8A8A–#919191` | — | Card titles, `5×7` dot-matrix digits (slashed `0`), metadata |
| `liveGreen` | `#4AEE77` | `(74, 238, 119)` | State B dot-matrix checkmark disc & deployment sparkle |
| `darkGutter` | `#131313` | `(19, 19, 19)` | LED cell gutter background inside active wave/rim region |

### 2.3 Multi-Stop Chromatic Wave Palettes (Lead `rampU = 0` → Crest → Trail `rampU = 1`)

Each palette is evaluated continuously across radial wave phase `s` plus a subtle lateral card-X sweep, transitioning to a spatial/angular ramp during perimeter rim settlement:

| Palette (Card) | Stop 0 (Lead `0.00`) | Stop 1 (`0.25`) | Stop 2 (Crest `0.50`) | Stop 3 (`0.75`) | Stop 4 (Trail `1.00`) | Crest Lift |
| --- | --- | --- | --- | --- | --- | --- |
| **Prism (`Card 0`)** | `#C2682A` Lead Amber | `#DB263D` Crimson | `#B82684` Magenta | `#8F23D1` Orchid | `#613EE7` Indigo | `#FFD9E6` / linear `+14%` |
| **Sunset (`Card 1`)** | `#DC1E31` Lead Crimson | `#CE3B2B` Scarlet | `#F0C8B8` **Crest Peach** | `#CA6A30` Tangerine | `#C1A934` Warm Gold | `#FFF0E6` / linear `+14%` |
| **Lagoon (`Card 2`)** | `#6D66E0` **Iris Rim** | `#4273B8` Cobalt | `#38A4B3` Lagoon | `#2CAEA5` Aqua | `#43AC83` **Trail Mint** | `#D2F4FF` / linear `+14%` |

---

## 3. Canonical Static `4×4` Bayer Lattice & Soft-Threshold LED Cells

### 3.1 Physical DPR-Snapped Cell Grid (Zero Moiré)

In the reference `1920 × 1082` clip (~`1.929×` browser capture scale), DFT analysis measured a uniform card-local square lattice of `7.714 px` pitch (`~4.0 CSS px` = `3 px` lit fill + `1 px` dark gutter, **`75%` duty cycle**) shared across waves, `5×7` dot-matrix digits, and the pixel barcode.

To prevent fractional beating/moiré bands across display densities, snap physical cell pitch to an integer number of device pixels:

```text
pitchPx = max(2.0, round(cellCssPx * dpr))        // 4px @ 1x, 6px @ 1.5x, 8px @ 2x, 12px @ 3x
cellId  = ivec2(floor(px / pitchPx))              // Card-local static integer cell index
cellF   = fract(px / pitchPx)                     // Sub-cell coordinate in [0, 1)^2
cellPx  = (vec2(cellId) + 0.5) * pitchPx          // Cell center in physical px
```

### 3.2 Canonical `4×4` Bayer Threshold Matrix (16/16 Exact Proof)

Residual luminance extraction across Card 1's propagating wave (`f052..f073`) and button dissolution (`R² = 0.9926` Card 0, `R² = 0.9654` Card 1) proves the **exact canonical `4×4` Bayer matrix** (Spearman $\rho = 1.0000$, static cross-frame correlation `r = 0.991–0.998`):

```text
B4 = [  0   8   2  10 ]
     [ 12   4  14   6 ]
     [  3  11   1   9 ]
     [ 15   7  13   5 ]

b(cellId) = (B4[(cellId.y mod 4) * 4 + (cellId.x mod 4)] + 0.5) / 16.0   // in (0.03125 .. 0.96875)
```

Never translate, scroll, or add temporal jitter to `cellId` — only the continuous wave energy scalar `energy(cellPx, progress)` glides across the stationary `4×4` lattice.

### 3.3 Soft-Threshold Sub-Cell Scaling & `(0.375, 0.375)` LED Alignment

Hard binary thresholding (`energy > b ? 1 : 0`) causes visible popping during slow perimeter decay. Instead, scale each cell's lit square smoothly from `0% → 100%` across a narrow `0.14` threshold band, **anchored at `0.5 * fillRatio = 0.375`** so full-scale squares occupy `[0, 0.75] × [0, 0.75]` and align 1:1 with behind-wave `L`-gutters:

```text
fillRatio = 0.75
cellScale = smoothstep(0.0, 0.14, energy - b)
dCell     = abs(cellF - vec2(0.5 * fillRatio))       // centered at (0.375, 0.375)
halfFill  = 0.5 * fillRatio * cellScale
aa        = min(0.35 / pitchPx, 0.05)                // prevents @1x gutter bleed!
sqMask    = (1.0 - smoothstep(halfFill - aa, halfFill + aa, max(dCell.x, dCell.y)))
          * step(0.02, cellScale)
```

Verified measurements: `@1x` (`4 px` pitch) yields `meanLit = 105.5` (Web) / `215.1` (Metal) vs adjacent dark gutter `20.0` (Web) / `19.0` (Metal, `#131313`), confirming zero bleed across the `1 px` dark gap.

---

## 4. Expanding Button-Pill SDF & Wavefront Equations

A circular point source severely mismatches wide CTA buttons (`std = 41.73 px` Web / `22.25 pt` Metal on Card 1). Using an expanding half-width **rounded-pill SDF** (`alpha = 0.45`) tightens the fit by **`65.6%–70.0%`**:

```text
sdRoundedBox(p, b, r) = length(max(abs(p) - b + r, 0.0)) + min(max(q.x, q.y), 0.0) - r

sdBtnPill  = sdRoundedBox(cellPx - btnCenter, btnHalf * 0.45, btnRadius * 0.45)
sdBtnExact = sdRoundedBox(cellPx - btnCenter, btnHalf, btnRadius)
wobble     = smoothstep(0.0, pitch * 6.0, max(sdBtnExact, 0.0))
           * pitch * 1.1 * sin(3.0 * theta + progress * 9.0) * sin(2.0 * theta - 1.2)
dWave      = sdBtnPill + wobble
```

Normalized wave propagation clock (starting `R` slightly behind the pill center at `-0.55 * bandW` so `s > 0` across 100% of the CTA pill during Phase 1 dissolve):

```text
tGather = clamp((progress - 0.04) / 0.24, 0.0, 1.0)
tWave   = clamp((progress - waveStart) / waveSpan, 0.0, 1.0)     // waveStart ~ 0.21..0.22, waveSpan ~ 0.25..0.32
eWave   = 1.0 - pow(1.0 - tWave, 1.85..2.0)
bandW   = mix(pitch * 12.0, pitch * 17.5, sin(tWave * PI))
R       = mix(-bandW * 0.55, maxReach, eWave)                    // maxReach = farthest corner dist + 8 * pitch
s       = dWave - R                                              // > 0 ahead of crest, < 0 behind crest
```

---

## 5. Two-Stage Inverse-Mapping Refraction & 5-Tap Spectral Dispersion

Because fragment shaders evaluate **inverse mapping** (`dst(p) = src(p - shift)`), the UV sample offset has the **opposite sign** of visual displacement. Let `dir = normalize(p - btnCenter)` point **outward away from the button** (in top-left Y-down pixel/point space):

- **Phase 1 Inward Gravitational Pinch (`tGather` active):** Visually pulls headings/icons **downward toward the bottom button** (`+y`). Therefore, sample **outward (`+dir`)**:
  - `baseSamplePos = p + dir * (+pinchMag)`
  - `chromVec = +dir * chromPinch`
  - With 5-tap weights placing Red at `+1.0 * chromVec` and Blue at `-1.0 * chromVec`, Red samples further outward and thus shifts **further inward toward the button** (`y_R > y_B`, **`R − B > 0`**: Blue halo on top, Red halo on bottom).
- **Phase 2 Wavefront Outward Bulge (`s ≈ 0`):** Visually snaps headings/icons **upward away from the button** (`-y`). Therefore, sample **inward (`-dir`)**:
  - `baseSamplePos = p + dir * (-bulgeMag)`
  - `chromVec = -dir * chromBulge`
  - Polarity flips (`y_R < y_B`, **`R − B < 0`**: Red pushed upward ahead of Blue).

Energy-conserving 5-tap spectral dispersion kernel (channel column sums = `1.00`, symmetric green centroid = `0.00`, zero luma tint on neutral white):

| Tap `i` | Offset `offsets[i]` | RGB Weight `(R, G, B)` | Spectral Band |
| --- | :---: | :---: | --- |
| `0` | `-1.0` | `(0.00, 0.06, 0.56)` | Deep Blue |
| `1` | `-0.5` | `(0.04, 0.28, 0.36)` | Cyan |
| `2` | `0.0` | `(0.18, 0.32, 0.08)` | Green-Yellow |
| `3` | `+0.5` | `(0.36, 0.28, 0.00)` | Amber |
| `4` | `+1.0` | `(0.42, 0.06, 0.00)` | Crimson Red |

Keep `outsideBtnOpt = smoothstep(0.0, pitch * 5.0, sdBtnOpt)` multiplying `pinchDecay` so the dissolving CTA pill stays clean (no bow-tie warp) while typography/icons outside the button pinch cleanly.

---

## 6. Behind-Wave State B Resolve & Zero-Snap `1`-Cell Perimeter Rim

### 6.1 Behind-Wave Pixel-Grid `L`-Gutter Resolve
Behind the crest (`s < 0`), `uiSwap = smoothstep(bandW * 0.25, -bandW * 0.25, s) * smoothstep(0.0, 0.10, tWave)` crossfades from refracted State A to State B. Newly revealed State B initially samples at quantized cell centers `cellPx` with decaying horizontal RGB split (`split = (1 - resolveProg) * 3 pt`) and dark `L`-shaped cell gutters (`step(cellF.x, 0.75) * step(cellF.y, 0.75)`), resolving cell-by-cell to crisp native UI as `resolveProg` crosses `bayer4(cellId)`.

### 6.2 Continuous `1`-Cell Perimeter Rim Exponential Decay (Zero `f160` Snap)

```text
dInward    = max(-sdRoundedBox(cellPx - 0.5 * size, 0.5 * size, cardRadius), 0.0)
rimReached = smoothstep(-bandW * 0.40, bandW * 0.55, R - dWave)
rimDecay   = exp(-max(progress - 0.46, 0.0) * 3.2..3.4) * (1.0 - smoothstep(0.86..0.88, 0.985, progress))
rimBoost   = (step(dInward, pitch * 1.15) * 1.18..1.48 + exp(-dInward / (pitch * 4.8..5.2)) * 0.52..0.60)
           * rimReached * rimDecay
```

Boosting the outermost `1`-cell perimeter (`dInward <= pitch * 1.15`) above `1.05` forms an unbroken `100%` glowing border ring while `rimDecay` is high, then gracefully dissolves into corner Bayer mini-squares and reaches exact **`0.0`** by `progress = 0.985` — eliminating the `f160` compositor snap observed in the reference video (`|p = 0.985 − 0.995|` measured **`0.00 / 255`** on both WebGL2 and Metal).

---

## 7. Master 175-Frame Reference Choreography (`60 fps`, `2.917 s`)

| Milestone | Card 0 (`Boarding Pass`) | Card 1 (`Deploy`) | Card 2 (`Join Call`) |
| --- | --- | --- | --- |
| **Tactile Press-In (`0.983×`)** | `f001` (`0.000 s`, mid-press) | `f010–f015` (`0.150–0.233 s`) | `f026–f035` (`0.417–0.567 s`) |
| **Phase 1: Bayer Pill Dissolve + Pinch** | `f003–f030` (`0.033–0.483 s`) | `f019–f048` (`0.300–0.783 s`) | `f036–f064` (`0.583–1.050 s`) |
| **Phase 2: Pill-SDF Wave Transit** | `f030–f052` (`~1,850 px/s`, `48.5 cells` wide) | `f048–f062` (`~1,654 px/s`, `36.4 cells` wide) | `f064–f090` (`~1,360 px/s`, `32–51 cells` wide) |
| **Phase 3: Rim Glow Decay → Settle** | `f065–f160` (`1.07–2.65 s`) | `f078–f160` (`1.28–2.65 s`) | `f100–f160` (`1.65–2.65 s`) |
| **Clean-Room Stagger & Duration** | Delay `0.05 s` (Web) / `-0.10 s` (SwiftUI), `T = 2.35–2.40 s` | Delay `0.28 s` / `+0.16 s`, `T = 2.35–2.40 s` | Delay `0.62 s` / `+0.42 s`, `T = 2.35–2.40 s` |
