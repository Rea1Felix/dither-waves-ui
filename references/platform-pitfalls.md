# Platform Implementation, Color Space, Lifecycle & Accessibility Pitfalls

Every pitfall below was encountered, diagnosed, and resolved with quantitative regression checks across both **Web (React + TypeScript + WebGL2 + Canvas2D)** and **Apple Native (SwiftUI + Metal `[[stitchable]]` `.layerEffect`, Swift 6)**.

---

## 1. Web: React + TypeScript + WebGL2 + Canvas2D Fallback

### 1.1 Dual Persistent `<canvas>` Nodes & Context-Loss Recovery
- **Pitfall:** Conditionally mounting `<canvas key="gl" />` vs `<canvas key="c2d" />` tears down DOM nodes on renderer toggle, breaks `HTMLCanvasElement` refs, and leaves blank cards if the browser drops the WebGL2 context (`WEBGL_lose_context`).
- **Fix (in `examples/web/DitherWaveCard.tsx` `DitherWaveSurface`):**
  1. Render **two persistent `<canvas>` nodes** (`glCanvasRef` + `c2dCanvasRef`) inside the overlay wrapper and toggle visibility via `style.display` — never unmount them across `webgl2 ↔ canvas2d` switches.
  2. Attach `webglcontextlost` (`e.preventDefault()`, increment `contextLostCount`, transparently fall back to Canvas2D for in-flight frames) and `webglcontextrestored` (recompile program, re-upload `uTexFrom` / `uTexTo` backing canvases, and resume WebGL2).
  3. Verified in Chrome CDP: `sameGlNode = true`, `sameC2dNode = true`, `glErrors = []`, and GPU `readPixels` returns vivid chromatic wave pixels immediately after `restoreContext()`.

### 1.2 Zero 60Hz React State Churn & SSR Safety
- **Pitfall:** Storing `progress` in React `useState` and calling `setProgress` inside `requestAnimationFrame` triggers 60 React reconciliations/sec per card, causing DOM jitter and dropped frames; referencing `window` or `document` during initial render breaks Next.js / React 19 SSR.
- **Fix:**
  - Keep all per-frame animation state (`progress`, `direction`, `lastTs`, `active`) inside mutable refs and drive `<canvas>` + card `transform: scale(...)` + overlay `opacity` imperatively inside `rAF`.
  - Call React `setDomState` **once** at the wave midpoint (`p >= 0.52`) and `setLiveMessage` **once** upon settlement (`p >= 1.0`). Independent Chrome CDP `MutationObserver` confirmed exactly **`2`** `childList` mutations across a full 140-frame transition (zero 60Hz churn), while Node React 19 `renderToString` succeeds cleanly (`17,738 B` HTML).

### 1.3 Post-Refraction `1 px` Dark-Mode Card Hairline
- **Pitfall:** Relying solely on CSS `border` beneath the WebGL2 canvas or baking the border into `uTexFrom` causes the `1 px` outer border to wobble and smear during Phase 1 pinch and Phase 2 bulge.
- **Fix:** Reconstruct the crisp `1 px` hairline inside `DITHER_WAVE_FRAG_GLSL` **after** refraction from `sdCard` (`smoothstep(-1.4 * uDpr, -0.5 * uDpr, sdCard) * (1.0 - smoothstep(-0.2 * uDpr, 0.4 * uDpr, sdCard))`), attenuated by `(1.0 - clamp(rimBoost, 0.0, 1.0))` so the `1`-cell chromatic rim seamlessly owns the perimeter while active and hands back to the subtle `rgba(255, 255, 255, 0.06)` border at rest.

### 1.4 Zero-Allocation 128-Bucket Canvas2D Fallback
- **Pitfall:** Calling `ctx.fillStyle = rgb(...)` per cell inside an `8,800`-cell JS loop allocates thousands of strings per frame and stalls GC at 30–40 fps.
- **Fix:** Precompute a `64`-stop base + `64`-stop crest-lift LUT (`LUT_SIZE = 64`, `PALETTE_LUTS`) once at module init and reuse static `128`-bucket coordinate arrays (`C2D_BUCKETS`, `C2D_DARK_CELLS`, `C2D_BTN_DISSOLVE_CELLS`) by resetting `.length = 0` each frame. Batch all squares sharing a bucket into one `ctx.fillStyle` assignment + tight `fillRect` pass. Verified at **`60.0 fps`** (`1.852 ms` avg draw time in headless Chrome).

### 1.5 Keyboard, ARIA, WCAG 2.2.2 & Reduced Motion
- Use native `<button type="button">` CTA pills with visible `:focus-visible` rings, `aria-pressed={domState === 'B'}`, and a card-scoped `aria-live="polite"` status region announcing state transitions once settled.
- Support both `Enter` and `Space` to toggle `A ↔ B` smoothly.
- Provide a WCAG 2.2.2 **Pause / Play Motion** control (`id="btn-pause"` and `window.__DITHER_DEBUG__.setPaused(...)` in `demo.html`) that freezes `rAF` progress cleanly (`Δ = 0` while paused) and resumes seamlessly.
- Honor `prefers-reduced-motion: reduce` and `?reduced-motion=1` by skipping press-in, pinch/bulge dispersion, and dither wave sweeps, swapping directly to settled State B (`MAE = 0.0000 / 255` vs settled B).

---

## 2. Apple Native: SwiftUI + Metal `[[stitchable]]` `.layerEffect` (Swift 6)

### 2.1 Empirical `.nonLinear` Premultiplied sRGB Handling (`.layerEffect` vs Compute Parity)
- **Pitfall:** Assuming `SwiftUI::Layer::sample(pos)` returns linear RGB causes `#131313` (`0.075`) dark gutters to render as washed-out `#4E4E4E` gray and desaturates the Prism/Sunset/Lagoon waves, creating mismatch against Metal compute textures.
- **Empirical Finding & Fix (in `examples/swiftui/DitherWaveShader.metal`):**
  - SwiftUI's default `.nonLinear` `.layerEffect` supplies `layer.sample(pos)` in **premultiplied sRGB** (`[R_srgb * A, G_srgb * A, B_srgb * A, A]`) in user-space points (`0..size`).
  - Both `[[stitchable]] half4 ditherWaveTransition(...)` and `kernel void ditherWaveTransitionKernel(...)` invoke the **exact same `ditherWaveCore` C++ template**:
    1. `sampleUnpremulLinear`: unpremultiply `rgb / a`, then apply exact **IEC 61966-2-1 `srgbToLinear`**.
    2. Perform 5-tap spectral dispersion, multi-stop palette interpolation (`samplePaletteLinear`), `#131313` dark gutter mixing, and soft-threshold LED compositing strictly in **linear light**.
    3. Encode back via exact **IEC 61966-2-1 `linearToSrgb`** and re-premultiply `half4(half3(outSrgb * finalA), half(finalA))`.
  - Verified on Apple M3 Pro GPU (`SwiftUI.ImageRenderer` `.layerEffect` vs compute kernel at `layerMode = 3`): **`MAE = 0.000 / 255`**, **Pearson `r = 1.000000`**.

### 2.2 Simultaneous Dual-Layer `ZStack` & `maxSampleOffset: 32 × 32`
- **Pitfall:** Swapping `contentA` for `contentB` at a single global threshold (`progress >= 0.34`) erases State A ahead of the expanding wave; applying `.layerEffect` without flattening child subviews breaks cross-subview refraction; using a tight `maxSampleOffset` clips peak pinch + 5-tap spectral dispersion (`~21.5 px` at `@2x` + `6.2 pt` chroma spread).
- **Fix (in `examples/swiftui/DitherWaveCardsView.swift` `DitherWaveCardContainer`):**
  1. Stack **both states simultaneously** inside a `ZStack` only while `isAnimating == true`:
     - Bottom layer (`layerMode = 2.0`): State B wrapped in `.drawingGroup(opaque: true)` + `.layerEffect(..., maxSampleOffset: CGSize(width: 32, height: 32))`, rendering the behind-wave pixel-grid `L`-gutter resolve.
     - Top layer (`layerMode = 1.0`): State A wrapped in `.drawingGroup(opaque: true)` + `.layerEffect(..., maxSampleOffset: CGSize(width: 32, height: 32))`, rendering Phase 1 pinch/dissolve, Phase 2 outward bulge, expanding Bayer wave, and `1`-cell rim with exact analytical alpha coverage over the bottom layer.
  2. When `!isAnimating` (`p <= 0.0001` or `p >= 0.9999`), render the plain native SwiftUI `contentA()` or `contentB()` view directly — zero offscreen GPU backing cost at rest.

### 2.3 Auto-Settling `TimelineView` to `0 Hz` Idle (Audit `#120 → #121` Fix)
- **Pitfall:** Computing `let paused = effectiveReduceMotion || controller.overrideProgress != nil || controller.triggerTimestamp == nil` without ever clearing `triggerTimestamp` after `transitionDuration` (`2.40 s`) unmounts `.layerEffect`, **but leaves `TimelineView(.animation(paused: false))` waking at 60/120Hz forever** once a card settles to State B!
- **Fix:** Add `DitherWaveController.settleIfCompleted(matching:at:)` (which clears `triggerTimestamp = nil` once `now >= start + transitionDuration` while keeping `isStateB == true` so `progress(...)` stays `1.0`) and drive it via a cancellable `.task(id: controller.triggerTimestamp)` modifier sleeping `remaining + 0.05` seconds. Re-triggering or resetting cancels the previous task cleanly and guarantees **`0 Hz` idle wakeups** once settled.

### 2.4 Custom `ShaderLibrary`, Pure-SwiftUI `Canvas` Fallback & Accessibility
- **Custom `ShaderLibrary` Injection:** Accept `shaderLibrary: ShaderLibrary = .default` on `DitherWaveCardContainer` and `DitherWaveShowcaseView` so host apps use `.default` while command-line harnesses and SwiftUI `ImageRenderer` tests pass `ShaderLibrary(url: metallibURL)` directly.
- **Pure-SwiftUI `Canvas` Fallback (`useMetal: false`):** `DitherWaveCanvasOverlay` mirrors the identical button-pill `sdRoundedBox`, static `4×4` Bayer matrix, `(0.375, 0.375)` sub-cell scaling, continuous `1`-cell rim decay, and IEC linear palette sampling in SwiftUI `Canvas` for Simulator/pre-Metal fallbacks (verified `19,076` vivid chroma samples).
- **Reduce Motion & VoiceOver:** Respect `@Environment(\.accessibilityReduceMotion)` (plus `forceReduceMotion` override for deterministic testing) by keeping `pressScale = 1.0` and swapping directly to settled State B (`maxDiff = 1.0 / 255`), and post `AccessibilityNotification.Announcement` when state changes complete.
- **Strict Swift 6 & Dual-SDK Hygiene:** Compile `DitherWaveShader.metal` with `-Wall -Wextra -Werror` on both `macosx` and `iphonesimulator`, and typecheck `DitherWaveCardsView.swift` with `-swift-version 6 -warnings-as-errors` on both `arm64-apple-macosx14.0` and `arm64-apple-ios17.0-simulator` (keep `@MainActor @Observable` on `DitherWaveController`, `Sendable` on value types, and zero macOS-only or iOS-only unguarded APIs).
