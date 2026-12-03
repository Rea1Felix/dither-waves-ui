---
name: dither-waves-ui
description: >-
  Builds 60fps dark-mode UI card state transitions driven by an expanding button-pill SDF
  chromatic dither wave on a static canonical 4x4 Bayer LED pixel lattice with soft-threshold
  sub-cell scaling, Phase 1 radial pinch to Phase 2 outward bulge 5-tap spectral dispersion,
  behind-wave L-gutter pixel resolve, and smooth 1-cell perimeter rim glow decay across 3 Bento
  presets (Boarding Pass Prism, Deploy Sunset, Join Call Lagoon) for React/TypeScript/WebGL2
  (with Canvas2D fallback) and SwiftUI [[stitchable]] Metal .layerEffect (macOS 14+ & iOS 17+,
  Swift 6, with pure-SwiftUI Canvas fallback). Use this skill whenever the user asks to build or
  customize dither waves, bayer dither shaders, chromatic dither transitions, pixel art UI
  transitions, pill SDF waves, LED pixel lattices, spectral pinch bulge refraction, dark mode
  card transitions, SwiftUI Metal .layerEffect card shaders, or WebGL2 dither shaders.
---

# Dark-Mode Bayer Chromatic Dither-Wave UI Cards (`dither-waves-ui`)

Build tactile, 60fps dark-mode UI card state transitions where clicking a CTA pill triggers a button-anchored press-in, canonical static `4×4` Bayer pill dissolution with inward gravitational chromatic pinch, an expanding button-pill SDF chromatic LED wave that flips dispersion to an outward bulge, behind-wave pixel-grid `L`-gutter UI resolution, and an exponentially decaying `1`-cell perimeter rim glow that settles cleanly with zero teardown snap.

**Attribution & Clean-Room Scope:** Inspired by `@_crisjav` / Cristian Javier ([`"dither waves in dark mode"`, X status `2128203597745934750`](https://x.com/_crisjav/status/2128203597745934750), 100% silent `1920×1082 @ 60 fps` clip) and the public browser preview of **UX Pilot Labs — Pixel Art UI Kit** (`https://uxpilot.ai/labs/pixel-art-ui`). No gated exports or non-OSI source code were accessed or copied; all optical specifications, shaders, and bundled React/WebGL2 and SwiftUI/Metal implementations are independent **clean-room reconstructions** derived from 175-frame FFmpeg Bayer forensics and independently verified via Chrome CDP WebGL2 (`ANGLE/Metal`) and dual-SDK Apple Silicon Swift 6 + Metal GPU builds.

---

## Three Bento Presets & Verified Quantitative Targets

| Card Preset | Geometry & Origin | Lead → Crest → Trail Palette | Verified Clean-Room Telemetry |
| --- | --- | --- | --- |
| **Card 0: `Boarding Pass`** | `352 × 400` (`r = 24`), bottom CTA pill sweeping upward (`TP 209` → `Boarding pass` + `5×7` dot-matrix + pixel barcode) | **Prism**: `#C2682A → #DB263D → #B82684 → #8F23D1 → #613EE7` | Bayer **Spearman $\rho = 1.000000$** (16/16), static `consec r = 0.9824` (Web) / `0.9937` (Metal), `134` verified soft-threshold mini-squares |
| **Card 1: `Deploy`** | `460 × 308` (`458 × 306` SwiftUI, `r = 24`), wide bottom CTA pill sweeping upward (`Deploy to production` → `Live in production` + live `#4AEE77` sparkle) | **Sunset**: `#DC1E31 → #CE3B2B → #F0C8B8 → #CA6A30 → #C1A934` (`#F0C8B8` at crest core) | Pill-SDF **`70.0%` tighter** (Web) / **`65.6%` tighter** (Metal) than circle; pinch `R−B = +9.20/+10.85 px` → bulge `−3.01/−8.48 px` |
| **Card 2: `Join Call`** | `460 × 76` (`458 × 74` SwiftUI, full capsule `r = H/2`), **right-anchored CTA pill** sweeping **right-to-left** (`Design review` → `You're in`) | **Lagoon**: `#6D66E0 → #4273B8 → #38A4B3 → #2CAEA5 → #43AC83` (Iris leads & rims, Mint trails) | `100.0%` continuous 1-cell border ring tapering smoothly to `0.0%` (`|p = 0.985 − 0.995|` **`maxDiff = 0.00 / 255`**) |

Dark-mode surface tokens: `#0A0A0A` canvas backdrop, `#181818` card surface, `#252525` inset panel (`#363636` hairline), `#FDFDFD → #353535` CTA pill, `#FFFFFF` primary / `#8A8A8A–#919191` muted ink, `#4AEE77` live status green, and `#131313` LED dark gutter.

---

## Four-Phase Optical & Dot-Matrix Pipeline

```text
State A (Idle, 0 Hz GPU/DOM) ──[CTA click / Enter / Space]──▶
  Phase 0 (p: 0.00 → 0.14): Tactile button-anchored press-in (scale 0.983x at p = 0.07 → rebound 1.0x)
  Phase 1 (p: 0.04 → 0.28): Static 4x4 Bayer CTA pill dissolve + inward radial UV pinch (+dir, R−B > 0) & 5-tap dispersion
  Phase 2 (p: 0.21 → 0.54): Expanding button-pill SDF (sdRoundedBox, α = 0.45) chromatic LED wave flips to outward bulge (−dir, R−B < 0)
  Phase 3 (p: 0.46 → 0.985): Behind-wave State B L-gutter pixel resolve + 1-cell perimeter rim exponential decay cleanly to 0
──[p >= 0.985 → 1.00]──▶ State B (Settled, 0 Hz idle, zero f160 compositor snap)
```

Read [references/bayer-optics-spec.md](./references/bayer-optics-spec.md) for exact equations, 175-frame choreography timings, canonical `4×4` Bayer matrix proofs, and FFmpeg provenance.

---

## Implementation Workflow

1. **Start from the verified clean-room platform references:**
   - **Web (React + TypeScript + WebGL2 + Canvas2D fallback):** [examples/web/DitherWaveCard.tsx](./examples/web/DitherWaveCard.tsx) and zero-build interactive playground [examples/web/demo.html](./examples/web/demo.html).
   - **Apple Native (SwiftUI + `[[stitchable]]` Metal `.layerEffect`, macOS 14+ & iOS 17+, Swift 6, + pure-SwiftUI `Canvas` fallback):** [examples/swiftui/DitherWaveShader.metal](./examples/swiftui/DitherWaveShader.metal) and [examples/swiftui/DitherWaveCardsView.swift](./examples/swiftui/DitherWaveCardsView.swift).
2. **Snap the card-local LED pixel lattice to integer physical device pixels:**
   - Compute `pitch = max(2, round(4.0 * dpr))` (`4 px` @ `1×`, `8 px` @ `2×`, `12 px` @ `3×`) with `75%` duty cycle (`3 px` fill + `1 px` gutter @ `1×`) and index the canonical `4×4` Bayer threshold statically in `cellId = floor(px / pitch)` — never scroll or jitter the matrix.
3. **Wire per-card pill-SDF waves, sign-reversing 5-tap dispersion, and dual-state reveal:**
   - Pass each card's exact `(btnCenter, btnHalf, btnRadius, cardRadius)` so Card 2 sweeps right-to-left from its right-side capsule pill; crossfade State A (ahead of crest `s > 0`, pinched/bulged) to State B (behind crest `s < 0`, pixel-snapped with `L`-gutter and RGB split resolving via `4×4` Bayer).
4. **Harden runtime lifecycle, color space, idle power, and accessibility:**
   - Apply [references/platform-pitfalls.md](./references/platform-pitfalls.md) for dual persistent WebGL2/Canvas2D `<canvas>` nodes, `webglcontextlost`/`restored` recovery, zero 60Hz React `setState` churn, SwiftUI IEC 61966-2-1 premultiplied sRGB handling, `TimelineView` `0 Hz` auto-settlement, `prefers-reduced-motion` / `accessibilityReduceMotion`, WCAG 2.2.2 Pause/Play, and ARIA / VoiceOver announcements.
5. **Validate builds, shaders, links, and cleanliness:** Run `./scripts/verify_skill_examples.sh` and confirm zero failures.

---

## Verified Engineering Pitfalls (Caught & Fixed During Audit)

Avoid these concrete defects surfaced and resolved across multi-pass independent verification:

### Optical, Lattice & Wavefront Pitfalls

1. **Inverted Pinch/Bulge UV Sign (Inverse-Mapping Trap):**
   - Because `dir = normalize(p - btnCenter)` points outward and fragment sampling is inverse mapping (`dst(p) = src(p - shift)`), negating the direction reverses both optical phases (bulging in Phase 1 and pinching in Phase 2).
   - **Fix:** Sample **outward (`+dir`)** for Phase 1 inward gravitational pinch so `R − B > 0` (Blue top / Red bottom), and sample **inward (`−dir`)** for Phase 2 outward wavefront bulge so `R − B < 0` (Red top / Blue bottom) — never invert them!
2. **LED `75%` Duty-Cycle Sub-Cell Alignment & `@1x` Gutter Bleed:**
   - Centering the `75%` square at `(0.5, 0.5)` with wide `aa = 0.75 / pitch` blurs across the `1 px` dark gutter at `DPR = 1` and misaligns with behind-wave `L`-gutters.
   - **Fix:** Anchor sub-cell scaling at `(0.5 * fillRatio, 0.5 * fillRatio) = (0.375, 0.375)` (spanning `[0, 0.75]` at full scale) with `aa = min(0.35 / pitch, 0.05)` and `cellScale = smoothstep(0.0, 0.14, energy - b)`, delivering crisp `#131313` dark gutters (`~19–21 / 255`, zero bleed) at both `@1x` and `@2x` and aligning 1:1 with behind-wave `L`-gutter resolve.
3. **Palette Ramp Order, Card 2 Right-Anchored Pill & Zero-Snap `1`-Cell Rim:**
   - Putting Sunset's `#F0C8B8` at the tail washes out trailing embers, reversing Lagoon puts Mint at the leading rim instead of Iris/Cobalt, hardcoding bottom-center pills breaks Card 2 (`Join Call`), and abrupt overlay teardown reproduces the reference clip's `f160` snap.
   - **Fix:** Order ramps strictly **Lead (`rampU = 0`) → Crest → Trail (`rampU = 1`)** (`#F0C8B8` at Sunset crest core; Lagoon Iris-lead `#6D66E0` → Mint-trail `#43AC83`; Prism warm-lead `#C2682A` → indigo-trail `#613EE7`), supply per-card button-pill `sdRoundedBox` geometry (Card 2 right-anchored capsule sweeping R→L), boost `dInward <= pitch * 1.15` above `1.05` for a `100%` continuous 1-cell border ring, and taper cleanly to `0` at `p >= 0.985` (`|p = 0.985 − 0.995| = 0.00 / 255`).

### WebGL2 + React Lifecycle & Accessibility Pitfalls

4. **Canvas Unmounting, Blurred Borders & 60Hz React Churn:**
   - Conditionally swapping `<canvas>` elements across `renderer` toggles or `webglcontextlost` breaks refs; baking the `1 px` card border into the refracted texture smears the card edge; calling `setState` per `rAF` frame causes 60Hz DOM thrashing.
   - **Fix:** Keep **dual persistent `<canvas>` nodes** (WebGL2 + Canvas2D) with `webglcontextlost`/`webglcontextrestored` recovery, render a crisp **post-refraction `1 px` card hairline** from `sdCard`, keep 60fps animation state strictly in refs (`2` DOM mutations across 140 frames), and ship `aria-pressed`, `aria-live="polite"`, WCAG 2.2.2 Pause/Play, and `?reduced-motion=1` (`MAE = 0.0000 / 255` vs settled State B).

### SwiftUI + Metal Pitfalls

5. **`.nonLinear` Premultiplied sRGB, Dual-Layer ZStack & `TimelineView` `0 Hz` Idle:**
   - SwiftUI's default `.nonLinear` `.layerEffect` supplies premultiplied **sRGB** (not linear) — omitting IEC 61966-2-1 sRGB↔Linear conversion washes out `#131313` gutters and palette saturation; swapping `contentA → contentB` globally at `p = 0.34` erases State A ahead of the wave; leaving `controller.triggerTimestamp` non-nil after settlement leaks 60/120Hz `TimelineView` wakeups forever.
   - **Fix:** Unpremultiply `layer.sample` → IEC `srgbToLinear` → optical shading → `linearToSrgb` → re-premultiply (verified **`MAE = 0.000 / 255`** `.layerEffect` vs compute parity), stack simultaneous `.drawingGroup(opaque: true)` State A (`layerMode = 1`) over State B (`layerMode = 2`) with `maxSampleOffset: CGSize(width: 32, height: 32)`, and attach `.task(id: controller.triggerTimestamp)` calling `DitherWaveController.settleIfCompleted(matching:)` so `TimelineView` pauses at **`0 Hz`** idle once settled.

---

## Validation Checklist

Run the bundled automated verifier from the skill directory:

```bash
./scripts/verify_skill_examples.sh
```

Confirm all checks pass:
- **Skill integrity:** `SKILL.md` frontmatter matches `dither-waves-ui`, all relative links across `SKILL.md`, `README.md`, and `references/` (including `./assets/preview.gif`) resolve, and zero local/ephemeral paths or UUIDs exist.
- **Metal shaders (`macosx` & `iphonesimulator`):** Zero warnings and zero errors under `xcrun metal -Wall -Wextra -Werror`.
- **SwiftUI (`macOS 14+` & `iOS 17+ Simulator`):** Zero warnings and zero errors under `swiftc -swift-version 6 -warnings-as-errors -parse-as-library -typecheck`.
- **WebGL2 React TSX & Demo HTML:** Zero strict TypeScript errors (`--strict --noUnusedLocals --noUnusedParameters --noEmit`) when `tsc` + `@types/react` are available; `demo.html` passes structural marker & `node --check` checks (`60.0 fps` WebGL2 `0.056 ms` draw, `window.__DITHER_DEBUG__` API).

---

## Bundled Files

- [references/bayer-optics-spec.md](./references/bayer-optics-spec.md) — Verified 1+2 Bento geometry, dark-mode tokens & Lead→Crest→Trail Prism/Sunset/Lagoon ramps, canonical static `4×4` Bayer matrix (16/16 Spearman $\rho = 1.0000$), soft-threshold sub-cell scaling, pill-SDF math, 5-tap inverse-mapping dispersion, 1-cell rim decay, and FFmpeg provenance.
- [references/platform-pitfalls.md](./references/platform-pitfalls.md) — Web (WebGL2 + Canvas2D zero-alloc bucket fallback, persistent `<canvas>`, ARIA/WCAG 2.2.2/Reduced Motion) and SwiftUI (`.layerEffect` premultiplied sRGB empirical finding, dual-layer `ZStack`, `TimelineView` `0 Hz` settlement, pure-SwiftUI `Canvas` fallback, VoiceOver) guides.
- [examples/web/DitherWaveCard.tsx](./examples/web/DitherWaveCard.tsx) — Production SSR-safe React + TypeScript + WebGL2 + Canvas2D fallback component (`DitherWaveCard`, `DitherWaveShowcase`, `DITHER_WAVE_FRAG_GLSL`).
- [examples/web/demo.html](./examples/web/demo.html) — Zero-build interactive WebGL2 & Canvas2D 3-card Bento playground with URL test flags and `window.__DITHER_DEBUG__`.
- [examples/swiftui/DitherWaveShader.metal](./examples/swiftui/DitherWaveShader.metal) — SwiftUI `[[stitchable]]` `.layerEffect` (`ditherWaveTransition`) & parity compute kernel (`ditherWaveTransitionKernel`).
- [examples/swiftui/DitherWaveCardsView.swift](./examples/swiftui/DitherWaveCardsView.swift) — Production Swift 6 SwiftUI component (`DitherWaveController`, `DitherWaveCardContainer`, `DitherWaveCanvasOverlay`, `DitherWaveShowcaseView`, 3 Bento cards).
- [scripts/verify_skill_examples.sh](./scripts/verify_skill_examples.sh) — Automated frontmatter, link, leak, dual-SDK Metal, dual-SDK Swift 6, strict TypeScript, and `demo.html` verifier.
