# `dither-waves-ui`

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Antigravity Skill](https://img.shields.io/badge/Antigravity-Skill-blue)](./SKILL.md)
[![WebGL2 & SwiftUI Metal](https://img.shields.io/badge/Targets-WebGL2%2FReact%20%7C%20SwiftUI%20Metal%20(Swift%206)-111111)](./examples)

<div align="center">

![Dark-Mode Bayer Chromatic Dither-Wave UI Cards Preview](./assets/preview.gif)

*Captured live from our clean-room WebGL2 [`examples/web/demo.html`](./examples/web/demo.html) demonstrating staggered 3-card Dark-Mode Bayer Chromatic Dither Waves (`Boarding Pass` Prism, `Deploy` Sunset, and `Join Call` Lagoon), button-pill SDF refraction, behind-wave `L`-gutter resolve, and zero-snap `1`-cell perimeter rim decay.*

</div>

An **Antigravity Skill** and verified cross-platform reference implementation for building **60fps Dark-Mode Bayer Chromatic Dither-Wave UI Card Transitions** in **React / TypeScript / WebGL2 (+ Canvas2D fallback)** and **SwiftUI `[[stitchable]]` Metal `.layerEffect` (macOS 14+ & iOS 17+, Swift 6, + pure-SwiftUI `Canvas` fallback)**.

Clicking a CTA pill triggers a synchronized 4-phase transition on a `#0A0A0A` OLED canvas: (0) tactile `0.983×` button-anchored press-in, (1) static canonical `4×4` Bayer CTA pill dissolution (`Spearman ρ = 1.0000`) with inward radial UV pinch and 5-tap spectral dispersion (`R − B > 0`), (2) an expanding button-pill SDF (`sdRoundedBox`, `65%–70%` tighter than a point circle) chromatic LED pixel wave (`75%` duty cycle, soft-threshold sub-cell scaling) flipping refraction to an outward bulge (`R − B < 0`), and (3) behind-wave `L`-gutter pixel UI resolution plus an exponentially decaying `1`-cell perimeter rim glow settling cleanly to `0` (`0.00 / 255` snap diff).

> **Attribution & Clean-Room Scope:** Inspired by `@_crisjav` / Cristian Javier ([`"dither waves in dark mode"`, X status `2128203597745934750`](https://x.com/_crisjav/status/2128203597745934750), 100% silent `1920×1082 @ 60 fps` clip) and the public browser preview of **UX Pilot Labs — Pixel Art UI Kit** (`https://uxpilot.ai/labs/pixel-art-ui`). No gated exports or non-OSI source code were accessed or copied; this skill, its optical specification, and all bundled React/WebGL2 and SwiftUI/Metal implementations are independent **clean-room reconstructions** derived from 175-frame FFmpeg Bayer forensics and independently verified on Chrome CDP WebGL2 and Apple Silicon Metal GPUs.

---

## Verified Cross-Platform Metrics

Independently audited across headless Chrome CDP (`ANGLE/Metal`, `DPR = 2` & `DPR = 1`), Node React 19 SSR (`renderToString`), `tsc --strict --noUnusedLocals --noUnusedParameters`, `xcrun metal -Wall -Wextra -Werror` (`macosx` + `iphonesimulator`), Swift 6 `-warnings-as-errors` (`macOS 14+` + `iOS 17+ Simulator`), and Apple M3 Pro GPU `ImageRenderer` pixel forensics:

| Verification Metric | Reference Video (`@_crisjav`) | WebGL2 + React | SwiftUI + Metal (Swift 6) |
| :--- | :---: | :---: | :---: |
| **Strict Static Checks** | `1920×1082 @ 60 fps` (`175 f`) | `tsc --strict`: **0 errors** · SSR: **`17,738 B`** | Dual-SDK Metal & Swift 6 `-Werror`: **0 warn/err** |
| **Runtime Perf & Idle** | `60 fps` showcase | WebGL2 **`60.0 fps` (`0.056 ms` draw)** · `2` DOM muts | `.layerEffect` vs compute **`MAE = 0.000/255`** · **`0 Hz`** idle |
| **Canonical `4×4` Bayer** | Spearman `ρ = 1.0000` (16/16) | **Spearman `ρ = 1.000000`** · static `r = 0.9824` | **Spearman `ρ = 1.000000`** · static `r = 0.9937` |
| **LED `75%` Duty (`@1x/@2x`)** | `7.714 px` (`3px` fill + `1px` gap) | `@1x` `105.5 / 20.0` · `@2x` `102.8 / 21.0` · `134` mini-sq | `@1x` & `@2x`: `lit 215.1 / gutter 19.0` (zero bleed) |
| **Pill-SDF vs Circle Fit** | `38%` tighter than circle | Card 1 **`70.0%` tighter** (`12.51` vs `41.73 px`) | Card 1 **`65.6%` tighter** (`7.64` vs `22.25 pt`) |
| **Dispersion Polarity Flip** | `+9.35 px` → `−4.83 px` | Pinch **`+9.20 px`** → Bulge **`−3.01 px`** | Pinch **`+10.85 px`** → Bulge **`−8.48 px`** |
| **1-Cell Rim & Zero Snap** | `100%` ring (video snaps `f160`) | `100.0% → 0.0%` · `|0.985−0.995|` **`0.00 / 255`** | `100.0% → 0.0%` · `p = 0.99` **`0.00 / 255`** |
| **Fallback & Accessibility** | Semantic buttons + reduced motion | Canvas2D **`60.0 fps`** · Reduced Motion `MAE 0.00` | Pure-SwiftUI `Canvas` · Reduce Motion `maxDiff 1/255` |

---

## Quick Preview (Zero Build)

Open the standalone interactive WebGL2 & Canvas2D 3-card Bento playground directly in your browser or via a local static server:

```bash
# macOS quick open
open examples/web/demo.html

# Or serve locally
python3 -m http.server 8000
# Visit http://localhost:8000/examples/web/demo.html
```

Useful URL flags for visual inspection and deterministic verification:
- `?demo=1` — trigger the full staggered 3-card Prism → Sunset → Lagoon showcase sweep automatically (pair with `&clean=1` to hide the studio control bar)
- `?t=0.92` — freeze deterministically at any timeline timestamp in seconds (`0.74` Card 0 Prism crest, `0.92` Card 1 Sunset pill-SDF crest, `1.48` Card 2 Lagoon R→L sweep, `1.98` 1-cell rim glow)
- `?card=0` | `?card=1` | `?card=2` — solo any individual Bento card (`Boarding Pass`, `Deploy`, or `Join Call`)
- `?renderer=canvas2d` — compare the zero-allocation 128-bucket Canvas2D fallback against WebGL2
- `?reduced-motion=1` — verify calm instant state swap with zero distortion or dither wave

---

## Installation (Antigravity Skill)

Clone directly into your **workspace skills directory** (project-scoped, recommended for team repos) or your **global skills directory** (available across all workspaces):

### Workspace Install (Project-Specific)

```bash
mkdir -p .agents/skills
git clone https://github.com/Rea1Felix/dither-waves-ui.git .agents/skills/dither-waves-ui
```

### Global Install (Machine-Local)

```bash
mkdir -p ~/.gemini/config/skills
git clone https://github.com/Rea1Felix/dither-waves-ui.git ~/.gemini/config/skills/dither-waves-ui
```

Because `SKILL.md` sits at the repository root and matches the folder name `dither-waves-ui`, Antigravity discovers it automatically on the next turn without extra setup.

---

## Repository Structure

```text
dither-waves-ui/
├── SKILL.md                                  # Antigravity skill entrypoint, 4-phase workflow & verified pitfalls
├── assets/
│   └── preview.gif                           # Live clean-room WebGL2 preview rendered from examples/web/demo.html
├── references/
│   ├── bayer-optics-spec.md                  # Bento geometry, palettes, 4x4 Bayer proofs, pill-SDF & dispersion math
│   └── platform-pitfalls.md                  # WebGL2/Canvas2D/ARIA & SwiftUI/.layerEffect/0Hz-idle engineering guides
├── examples/
│   ├── web/
│   │   ├── DitherWaveCard.tsx                # Production SSR-safe React + TypeScript + WebGL2 + Canvas2D component
│   │   └── demo.html                         # Zero-build interactive WebGL2/Canvas2D 3-card Bento playground
│   └── swiftui/
│       ├── DitherWaveShader.metal            # SwiftUI [[stitchable]] .layerEffect & parity Metal compute kernel
│       └── DitherWaveCardsView.swift         # Production Swift 6 SwiftUI component, 0Hz settle & Canvas fallback
├── scripts/
│   └── verify_skill_examples.sh              # Automated frontmatter, link, leak, Metal, Swift 6, TSX & demo.html verifier
├── LICENSE                                   # MIT License
└── README.md
```

Key documentation links:
- [Skill Entrypoint (`SKILL.md`)](./SKILL.md)
- [Bayer Optics, Pill-SDF Geometry & Forensic Specification](./references/bayer-optics-spec.md)
- [Platform Implementation, Color Space & Accessibility Pitfalls](./references/platform-pitfalls.md)
- [React + WebGL2 Component (`DitherWaveCard.tsx`)](./examples/web/DitherWaveCard.tsx)
- [Interactive WebGL2 Playground (`demo.html`)](./examples/web/demo.html)
- [SwiftUI Metal Shader (`DitherWaveShader.metal`)](./examples/swiftui/DitherWaveShader.metal)
- [SwiftUI Swift 6 Component (`DitherWaveCardsView.swift`)](./examples/swiftui/DitherWaveCardsView.swift)

---

## Verification

Run the bundled validation script from the repository root:

```bash
./scripts/verify_skill_examples.sh
```

The script validates:
1. `SKILL.md` YAML frontmatter (`name: dither-waves-ui`), all relative Markdown links across `SKILL.md`, `README.md`, and `references/` (including `./assets/preview.gif`), and zero leaked local/ephemeral workspace paths or UUIDs.
2. Metal shader compilation (`xcrun metal -Wall -Wextra -Werror`) on `examples/swiftui/DitherWaveShader.metal` for both **macOS** (`macosx`) and **iOS Simulator** (`iphonesimulator`) when Xcode Metal tools are installed.
3. Swift 6 strict typechecking (`-swift-version 6 -warnings-as-errors -parse-as-library -typecheck`) on `examples/swiftui/DitherWaveCardsView.swift` for both **macOS 14+ (`arm64-apple-macosx14.0`)** and **iOS 17+ Simulator (`arm64-apple-ios17.0-simulator`)**.
4. Strict TypeScript checking (`--strict --noUnusedLocals --noUnusedParameters --noEmit`) on `examples/web/DitherWaveCard.tsx` when `tsc` and `@types/react` are available.
5. Structural accessibility/debug markers and inline JavaScript syntax (`node --check`) on `examples/web/demo.html`.

---

## License

MIT License — Copyright (c) 2026 [Rea1Felix](https://github.com/Rea1Felix). See [LICENSE](./LICENSE).
