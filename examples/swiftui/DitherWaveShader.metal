// DitherWaveShader.metal
// Clean-room SwiftUI [[stitchable]] .layerEffect + standalone Metal compute kernel
// for Dark-Mode Bayer Chromatic Dither-Wave UI Card transitions (iOS 17+ / macOS 14+).
//
// Empirical color-space note (verified on Xcode 27.1 / macOS 27 SwiftUI ImageRenderer):
// SwiftUI's default `.nonLinear` .layerEffect supplies `layer.sample(pos)` in premultiplied sRGB
// (`[R_srgb*A, G_srgb*A, B_srgb*A, A]`) with `position` in user-space points (`0..size`).
// Both `ditherWaveTransition` and `ditherWaveTransitionKernel` invoke the exact same
// `ditherWaveCore` template: unpremultiply -> IEC 61966-2-1 sRGB->Linear -> optical dispersion,
// linear multi-stop palette blending, LED grid & Bayer soft-threshold compositing ->
// IEC 61966-2-1 Linear->sRGB -> re-premultiply.

#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>

using namespace metal;

// Canonical static 4x4 Bayer ordered dither matrix (0..15 / 16)
constant float kBayer4[16] = {
     0.0f,  8.0f,  2.0f, 10.0f,
    12.0f,  4.0f, 14.0f,  6.0f,
     3.0f, 11.0f,  1.0f,  9.0f,
    15.0f,  7.0f, 13.0f,  5.0f
};

// 5-tap spectral dispersion offsets & channel weights (normalized column sums = 1.0,
// symmetric green centroid = 0.0, R-B spread = +1.32 * chromMag).
constant float kSpectralOffsets[5] = { -1.0f, -0.5f, 0.0f, 0.5f, 1.0f };
constant float3 kSpectralWeights[5] = {
    float3(0.00f, 0.06f, 0.56f), // deep blue
    float3(0.04f, 0.28f, 0.36f), // cyan
    float3(0.18f, 0.32f, 0.08f), // green-yellow
    float3(0.36f, 0.28f, 0.00f), // amber
    float3(0.42f, 0.06f, 0.00f)  // crimson red
};

// Extracted forensic multi-stop sRGB chromatic wave ramps (Lead -> Crest -> Trail)
// Palette 0: Prism (Card 0 Boarding Pass) — Amber -> Crimson -> Magenta -> Orchid -> Indigo
constant float3 kPalettePrism[5] = {
    float3(194.0f / 255.0f, 104.0f / 255.0f,  42.0f / 255.0f), // #C2682A Lead Amber
    float3(219.0f / 255.0f,  38.0f / 255.0f,  61.0f / 255.0f), // #DB263D Crimson
    float3(184.0f / 255.0f,  38.0f / 255.0f, 132.0f / 255.0f), // #B82684 Magenta
    float3(143.0f / 255.0f,  35.0f / 255.0f, 209.0f / 255.0f), // #8F23D1 Orchid
    float3( 97.0f / 255.0f,  62.0f / 255.0f, 231.0f / 255.0f)  // #613EE7 Indigo
};

// Palette 1: Sunset (Card 1 Deploy) — Crimson -> Scarlet -> Crest Peach -> Tangerine -> Warm Gold
constant float3 kPaletteSunset[5] = {
    float3(220.0f / 255.0f,  30.0f / 255.0f,  49.0f / 255.0f), // #DC1E31 Lead Crimson
    float3(206.0f / 255.0f,  59.0f / 255.0f,  43.0f / 255.0f), // #CE3B2B Scarlet
    float3(240.0f / 255.0f, 200.0f / 255.0f, 184.0f / 255.0f), // #F0C8B8 Crest Peach
    float3(202.0f / 255.0f, 106.0f / 255.0f,  48.0f / 255.0f), // #CA6A30 Tangerine
    float3(193.0f / 255.0f, 169.0f / 255.0f,  52.0f / 255.0f)  // #C1A934 Warm Gold
};

// Palette 2: Lagoon (Card 2 Join Call) — Iris Rim -> Cobalt -> Lagoon -> Aqua -> Trail Mint
constant float3 kPaletteLagoon[5] = {
    float3(109.0f / 255.0f, 102.0f / 255.0f, 224.0f / 255.0f), // #6D66E0 Iris Rim
    float3( 66.0f / 255.0f, 115.0f / 255.0f, 184.0f / 255.0f), // #4273B8 Cobalt
    float3( 56.0f / 255.0f, 164.0f / 255.0f, 179.0f / 255.0f), // #38A4B3 Lagoon
    float3( 44.0f / 255.0f, 174.0f / 255.0f, 165.0f / 255.0f), // #2CAEA5 Aqua
    float3( 67.0f / 255.0f, 172.0f / 255.0f, 131.0f / 255.0f)  // #43AC83 Trail Mint
};

// Uniform block shared between Swift harness and `ditherWaveTransitionKernel`
struct DitherWaveUniforms {
    float2 size;         // Card size in points
    float2 btnCenterPt;  // CTA button pill center in card-local points
    float2 btnHalfPt;    // CTA button pill half-size in card-local points
    float  displayScale; // Backing scale factor (1.0, 2.0, 3.0)
    float  cellPt;       // Logical LED cell pitch in points (default 4.0)
    float  cardRadiusPt; // Card corner radius in points
    float  btnRadiusPt;  // Button pill corner radius in points
    float  progress;     // Normalized transition progress [0..1]
    float  paletteIndex; // 0 = Prism, 1 = Sunset, 2 = Lagoon
    float  layerMode;    // 0 = dual-tex A+B, 1 = SwiftUI State A+Wave top, 2 = SwiftUI State B base, 3 = single-layer
    float  _pad0;
};

// Exact IEC 61966-2-1 sRGB <-> Linear transfer functions
static inline float srgbToLinearChannel(float c) {
    float clamped = clamp(c, 0.0f, 1.0f);
    return (clamped <= 0.04045f)
        ? (clamped / 12.92f)
        : pow((clamped + 0.055f) / 1.055f, 2.4f);
}

static inline float3 srgbToLinear(float3 c) {
    return float3(
        srgbToLinearChannel(c.r),
        srgbToLinearChannel(c.g),
        srgbToLinearChannel(c.b)
    );
}

static inline float linearToSrgbChannel(float c) {
    float clamped = clamp(c, 0.0f, 1.0f);
    return (clamped <= 0.0031308f)
        ? (clamped * 12.92f)
        : (1.055f * pow(clamped, 1.0f / 2.4f) - 0.055f);
}

static inline float3 linearToSrgb(float3 c) {
    return float3(
        linearToSrgbChannel(c.r),
        linearToSrgbChannel(c.g),
        linearToSrgbChannel(c.b)
    );
}

static inline float bayer4Threshold(int2 cell) {
    int x = ((cell.x % 4) + 4) % 4;
    int y = ((cell.y % 4) + 4) % 4;
    return (kBayer4[y * 4 + x] + 0.5f) / 16.0f;
}

static inline float sdRoundedBox(float2 p, float2 b, float r) {
    float clampedR = min(r, min(b.x, b.y));
    float2 q = abs(p) - b + clampedR;
    return length(max(q, float2(0.0f))) + min(max(q.x, q.y), 0.0f) - clampedR;
}

static inline float3 samplePaletteLinear(float t, int paletteId) {
    float x = clamp(t, 0.0f, 1.0f) * 4.0f;
    int idx = min(int(floor(x)), 3);
    float frac = fract(x);

    float3 s0;
    float3 s1;
    if (paletteId == 1) {
        s0 = kPaletteSunset[idx];
        s1 = kPaletteSunset[idx + 1];
    } else if (paletteId == 2) {
        s0 = kPaletteLagoon[idx];
        s1 = kPaletteLagoon[idx + 1];
    } else {
        s0 = kPalettePrism[idx];
        s1 = kPalettePrism[idx + 1];
    }
    return mix(srgbToLinear(s0), srgbToLinear(s1), frac);
}

static inline float4 sampleUnpremulLinear(half4 premulSrgb) {
    float a = clamp(float(premulSrgb.a), 0.0f, 1.0f);
    float3 srgb = (a > 1e-4f) ? clamp(float3(premulSrgb.rgb) / a, float3(0.0f), float3(1.0f)) : float3(0.0f);
    return float4(srgbToLinear(srgb), a);
}

// Sampler adapter for SwiftUI::Layer (.layerEffect)
struct SwiftUILayerSampler {
    SwiftUI::Layer layer;
    float2 size;

    inline half4 sample(float2 posPt) const {
        return layer.sample(clamp(posPt, float2(0.0f), size));
    }
};

// Sampler adapter for standalone Metal compute textures (matched point space)
struct ComputeTextureSampler {
    texture2d<half, access::sample> tex;
    float2 size;

    inline half4 sample(float2 posPt) const {
        constexpr sampler linearClamp(coord::normalized, address::clamp_to_edge, filter::linear);
        float2 safeSize = max(size, float2(1.0f));
        float2 uv = clamp(posPt / safeSize, float2(0.0f), float2(1.0f));
        return tex.sample(linearClamp, uv);
    }
};

template <typename SamplerT>
static inline float3 sampleDispersedLinear(SamplerT src, float2 basePosPt, float2 chromVecPt, float3 fallbackLin) {
    float3 acc = float3(0.0f);
    for (int i = 0; i < 5; ++i) {
        float2 p = basePosPt + chromVecPt * kSpectralOffsets[i];
        float4 tap = sampleUnpremulLinear(src.sample(p));
        float3 col = mix(fallbackLin, tap.rgb, tap.a);
        acc += col * kSpectralWeights[i];
    }
    return acc;
}

// Shared core shading function invoked by BOTH SwiftUI [[stitchable]] .layerEffect
// (`ditherWaveTransition`) and the standalone Metal compute kernel (`ditherWaveTransitionKernel`).
template <typename SamplerA, typename SamplerB>
static inline half4 ditherWaveCore(
    float2 position,
    SamplerA srcA,
    SamplerB srcB,
    float2 size,
    float displayScale,
    float cellPt,
    float cardRadiusPt,
    float2 btnCenterPt,
    float2 btnHalfPt,
    float btnRadiusPt,
    float progress,
    float paletteIndex,
    int layerMode
) {
    const float kFillRatio = 0.75f; // 3pt lit LED square + 1pt dark gutter (75% duty cycle)

    // 1. DPR-snapped integer physical cell pitch -> moire-free static card-local lattice
    float safeScale = max(displayScale, 1.0f);
    float pitchPx = max(2.0f, round(max(cellPt, 1.0f) * safeScale));
    float pitchPt = pitchPx / safeScale;

    int2 cellId = int2(floor(position / pitchPt));
    float2 cellF = fract(position / pitchPt);
    float2 cellCenter = (float2(cellId) + 0.5f) * pitchPt;

    // Fast path when settled/idle (exact zero overhead, zero teardown snap)
    float clampedProgress = clamp(progress, 0.0f, 1.0f);
    if (clampedProgress <= 0.0001f) {
        if (layerMode == 2) {
            return srcB.sample(position);
        }
        return srcA.sample(position);
    }
    if (clampedProgress >= 0.9999f) {
        if (layerMode == 1) {
            return half4(0.0h, 0.0h, 0.0h, 0.0h);
        }
        return srcB.sample(position);
    }

    // Card rounded-box clip alpha (soft 1-physical-px edge)
    float sdCardPx = sdRoundedBox(position - 0.5f * size, 0.5f * size, cardRadiusPt) * safeScale;
    float cardAlpha = 1.0f - smoothstep(-0.75f, 0.75f, sdCardPx);
    if (cardAlpha <= 0.001f) {
        return half4(0.0h, 0.0h, 0.0h, 0.0h);
    }

    // 2. Expanding Button-Pill SDF (sdRoundedBox, alpha = 0.45 half-width blend, NOT circle!)
    float2 toBtnCell = cellCenter - btnCenterPt;
    float thetaCell = atan2(toBtnCell.y, toBtnCell.x);
    float sdBtnPill = sdRoundedBox(toBtnCell, btnHalfPt * 0.45f, btnRadiusPt * 0.45f);
    float sdBtnExact = sdRoundedBox(toBtnCell, btnHalfPt, btnRadiusPt);
    float wobbleWeight = smoothstep(0.0f, pitchPt * 6.0f, max(sdBtnExact, 0.0f));
    float wobble = wobbleWeight * pitchPt * 1.1f * sin(3.0f * thetaCell + clampedProgress * 9.0f)
                 * sin(2.0f * thetaCell - 1.2f);
    float dWave = sdBtnPill + wobble;

    // Continuous optical SDF for smooth text refraction (avoids stair-stepping on glyphs)
    float2 toBtnOpt = position - btnCenterPt;
    float2 dirOpt = normalize(toBtnOpt + float2(1e-4f, 0.0f));
    float sdBtnOpt = sdRoundedBox(toBtnOpt, btnHalfPt, btnRadiusPt);
    float sdBtnPillOpt = sdRoundedBox(toBtnOpt, btnHalfPt * 0.45f, btnRadiusPt * 0.45f);

    // 3. Normalized 4-phase transition clocks with per-card button-to-farthest-corner reach
    float dTL = length(float2(0.0f, 0.0f) - btnCenterPt);
    float dTR = length(float2(size.x, 0.0f) - btnCenterPt);
    float dBL = length(float2(0.0f, size.y) - btnCenterPt);
    float dBR = length(float2(size.x, size.y) - btnCenterPt);
    float maxReach = max(max(dTL, dTR), max(dBL, dBR)) + pitchPt * 8.0f;
    float maxDiag = max(length(size), 1.0f);

    float tGather = clamp((clampedProgress - 0.04f) / 0.24f, 0.0f, 1.0f);
    float tWave = clamp((clampedProgress - 0.22f) / 0.32f, 0.0f, 1.0f);
    float eWave = 1.0f - pow(1.0f - tWave, 1.85f);
    float bandW = mix(pitchPt * 12.0f, pitchPt * 17.5f, sin(tWave * M_PI_F));
    // Start R behind the pill center (-0.55 * bandW) so s > 0 across 100% of the CTA pill during Phase 1 gather
    float R = mix(-bandW * 0.55f, maxReach, eWave);
    float s = dWave - R; // >0 ahead of wave crest, <0 behind wave crest
    float sOpt = sdBtnPillOpt - R;

    float b = bayer4Threshold(cellId);

    // Behind-wave State B reveal progress (pixel-grid + L-gutter + RGB split -> crisp native UI)
    float resolveProg = clamp((-s) / (bandW * 1.45f), 0.0f, 1.0f) * smoothstep(0.0f, 0.10f, tWave);
    resolveProg = max(resolveProg, smoothstep(0.76f, 0.92f, clampedProgress));

    // SwiftUI Layer Mode 2: State B background layer (resolves cleanly behind wave crest)
    if (layerMode == 2) {
        float4 crispB = sampleUnpremulLinear(srcB.sample(position));
        float3 colBLin = crispB.rgb;
        if (resolveProg < 0.999f) {
            float splitPt = (1.0f - resolveProg) * 3.0f;
            float rB = sampleUnpremulLinear(srcB.sample(cellCenter + float2( splitPt, 0.0f))).r;
            float gB = sampleUnpremulLinear(srcB.sample(cellCenter)).g;
            float bB = sampleUnpremulLinear(srcB.sample(cellCenter + float2(-splitPt, 0.0f))).b;
            float3 colBPixLin = float3(rB, gB, bB);
            float lGutter = step(cellF.x, kFillRatio) * step(cellF.y, kFillRatio);
            colBPixLin *= mix(0.24f, 1.0f, lGutter);
            float crispMix = smoothstep(b - 0.08f, b + 0.08f, resolveProg);
            colBLin = mix(colBPixLin, crispB.rgb, crispMix);
        }
        float outA = crispB.a * cardAlpha;
        float3 outSrgb = linearToSrgb(colBLin);
        return half4(half3(outSrgb * outA), half(outA));
    }

    // 4. Phase 1 Inward Pinch (R - B > 0) -> Phase 2 Outward Bulge (R - B < 0)
    // Inverse mapping in top-left point space (+y down):
    //   dirOpt points OUTWARD away from button.
    //   Pulling UI INWARD samples OUTWARD (+dirOpt); pushing UI OUTWARD samples INWARD (-dirOpt).
    //   5-tap spectral weights place Red at +chromVec and Blue at -chromVec:
    //     Phase 1 (chromMag > 0): Red pulled further toward button -> y_R > y_B (R - B > 0).
    //     Phase 2 (chromMag < 0): Red pushed further away from button -> y_R < y_B (R - B < 0).
    float pinchEnv = sin(tGather * M_PI_F) * (1.0f - smoothstep(0.0f, 0.22f, tWave));
    float bulgeEnv = exp(-pow(sOpt / (bandW * 0.65f), 2.0f))
                   * smoothstep(0.0f, 0.08f, tWave)
                   * (1.0f - smoothstep(0.68f, 0.94f, clampedProgress));
    // Keep the dissolving CTA pill geometry undistorted (no bow-tie pinch); pinch only UI outside the pill
    float outsideBtnOpt = smoothstep(0.0f, pitchPt * 5.0f, sdBtnOpt);
    float pinchDecay = exp(-max(sdBtnOpt, 0.0f) / (maxDiag * 0.78f)) * outsideBtnOpt;

    float pinchMag = 15.0f * pinchEnv * pinchDecay;
    float bulgeMag = 9.0f * bulgeEnv;
    float2 baseSamplePos = position + dirOpt * (pinchMag - bulgeMag);

    float chromMag = 6.2f * pinchEnv * pinchDecay - 5.2f * bulgeEnv;
    float2 chromSampleVec = dirOpt * chromMag;

    float3 cardSurfaceLin = srgbToLinear(float3(24.0f / 255.0f));
    float4 baseSampleA = sampleUnpremulLinear(srcA.sample(baseSamplePos));
    float3 baseALin = mix(cardSurfaceLin, baseSampleA.rgb, baseSampleA.a);
    float3 colALin = (length(chromSampleVec) > 0.12f)
        ? sampleDispersedLinear(srcA, baseSamplePos, chromSampleVec, cardSurfaceLin)
        : baseALin;

    // Phase 1 CTA button Bayer dissolution (#FDFDFD pill -> #181818 surface via canonical 4x4 B4)
    if (sdBtnExact <= 0.0f && tGather > 0.0f && s > 0.0f) {
        float keepThreshold = 1.0f - smoothstep(0.0f, 0.92f, tGather);
        float btnKeep = smoothstep(b - 0.03f, b + 0.03f, keepThreshold);
        colALin = mix(cardSurfaceLin, colALin, btnKeep);
    }

    // 5. Wave Band + Gather Halo + Continuous 1-Cell Perimeter Rim Exponential Decay (Zero Snap)
    float waveDecay = 1.0f - smoothstep(0.52f, 0.90f, clampedProgress);
    float waveBand = exp(-pow(s / (bandW * 0.62f), 2.0f))
                   * smoothstep(0.0f, 0.08f, tWave)
                   * waveDecay;
    // Keep gather halo softly outside the dissolving CTA pill so Phase 1 reveals clean 4x4 Bayer crosses across the entire pill
    float outsidePill = smoothstep(-pitchPt * 0.5f, pitchPt * 3.0f, sdBtnExact);
    float gatherHalo = exp(-max(sdBtnExact, 0.0f) / (pitchPt * 8.0f))
                     * outsidePill
                     * pow(tGather, 1.3f) * sin(tGather * M_PI_F) * 0.58f;

    float dInward = max(-sdRoundedBox(cellCenter - 0.5f * size, 0.5f * size, cardRadiusPt), 0.0f);
    float rimReached = smoothstep(-bandW * 0.40f, bandW * 0.55f, R - dWave);
    float rimExp = exp(-max(clampedProgress - 0.46f, 0.0f) * 3.4f);
    float rimTaper = 1.0f - smoothstep(0.86f, 0.985f, clampedProgress);
    float rimDecay = rimExp * rimTaper;
    float outerRing = step(dInward, pitchPt * 1.15f);
    float rimBoost = (outerRing * 1.48f + exp(-dInward / (pitchPt * 5.2f)) * 0.52f)
                   * rimReached * rimDecay;

    float energy = clamp(waveBand * 1.38f + gatherHalo + rimBoost, 0.0f, 1.45f);

    // 6. Soft-Threshold Sub-Cell Square Scaling (0 -> 100%, anchored at 0.375 for zero gutter bleed)
    float cellScale = smoothstep(0.0f, 0.14f, energy - b);
    float2 dCell = abs(cellF - float2(0.5f * kFillRatio));
    float halfFill = 0.5f * kFillRatio * cellScale;
    float aa = min(0.35f / pitchPx, 0.05f);
    float sqMask = (1.0f - smoothstep(halfFill - aa, halfFill + aa, max(dCell.x, dCell.y)))
                 * step(0.02f, cellScale);

    // 7. Continuous Multi-Stop Chromatic Wave Ramp (radial phase + lateral sweep + crest hot lift)
    float normX = cellCenter.x / max(size.x, 1.0f);
    float normY = cellCenter.y / max(size.y, 1.0f);
    float radialRampU = clamp(0.5f - s / (bandW * 1.6f) + (normX - 0.5f) * 0.38f, 0.0f, 1.0f);
    float spatialRimU = clamp(0.15f + normX * 0.70f + (normY - 0.5f) * 0.25f, 0.0f, 1.0f);
    float rimDominance = clamp(rimBoost / max(waveBand * 1.38f + rimBoost + 1e-4f, 1e-4f), 0.0f, 1.0f);
    float rampU = mix(radialRampU, spatialRimU, rimDominance * smoothstep(0.40f, 0.54f, clampedProgress));

    int palId = int(round(paletteIndex));
    float3 waveLin = samplePaletteLinear(rampU, palId);
    // Subtle peak crest highlight in linear light (keeps Prism/Sunset/Lagoon deeply saturated like the video)
    float coreHot = smoothstep(0.96f, 1.38f, waveBand * 1.38f);
    waveLin = mix(waveLin, float3(1.0f), coreHot * 0.14f);

    // Darken cell gutters inside active wave/rim region for LED dot-matrix contrast (#131313)
    float3 darkGutterLin = srgbToLinear(float3(19.0f / 255.0f));
    float darkCover = clamp(waveBand * 1.2f + rimBoost * 0.58f, 0.0f, 1.0f) * 0.78f;
    float sqAlpha = sqMask * clamp(energy * 1.15f, 0.0f, 1.0f);

    // Underlying UI crossfade centered on the wave crest (s = 0), strictly 0 before wave launch
    float uiSwap = smoothstep(bandW * 0.25f, -bandW * 0.25f, s) * smoothstep(0.0f, 0.10f, tWave);
    uiSwap = max(uiSwap, smoothstep(0.84f, 0.96f, clampedProgress));

    // SwiftUI Layer Mode 1: State A + Chromatic Bayer Wave/Rim top layer composited over Mode 2
    if (layerMode == 1) {
        float aCov = 1.0f - uiSwap;
        float remB = (1.0f - aCov) * (1.0f - darkCover) * (1.0f - sqAlpha);
        float srcAAlpha = clamp(1.0f - remB, 0.0f, 1.0f);
        if (srcAAlpha <= 1e-4f) {
            return half4(0.0h, 0.0h, 0.0h, 0.0h);
        }
        float3 contribLin = (1.0f - sqAlpha) * ((1.0f - darkCover) * aCov * colALin + darkCover * darkGutterLin)
                          + sqAlpha * waveLin;
        float3 unpremulLin = clamp(contribLin / srcAAlpha, float3(0.0f), float3(1.0f));
        float3 outSrgb = linearToSrgb(unpremulLin);
        float finalA = srcAAlpha * cardAlpha;
        return half4(half3(outSrgb * finalA), half(finalA));
    }

    // Unified Modes 0 (dual-texture compute A+B) and 3 (single-layer SwiftUI/compute parity)
    float4 crispB = sampleUnpremulLinear(srcB.sample(position));
    float3 colBLin = crispB.rgb;
    if (resolveProg < 0.999f) {
        float splitPt = (1.0f - resolveProg) * 3.0f;
        float rB = sampleUnpremulLinear(srcB.sample(cellCenter + float2( splitPt, 0.0f))).r;
        float gB = sampleUnpremulLinear(srcB.sample(cellCenter)).g;
        float bB = sampleUnpremulLinear(srcB.sample(cellCenter + float2(-splitPt, 0.0f))).b;
        float3 colBPixLin = float3(rB, gB, bB);
        float lGutter = step(cellF.x, kFillRatio) * step(cellF.y, kFillRatio);
        colBPixLin *= mix(0.24f, 1.0f, lGutter);
        float crispMix = smoothstep(b - 0.08f, b + 0.08f, resolveProg);
        colBLin = mix(colBPixLin, crispB.rgb, crispMix);
    }

    float3 baseLin = mix(colALin, colBLin, uiSwap);
    float3 darkGridLin = mix(baseLin, darkGutterLin, darkCover);
    float3 outLin = mix(darkGridLin, waveLin, sqAlpha);

    float baseAlpha = mix(baseSampleA.a, crispB.a, uiSwap);
    float finalAlpha = max(baseAlpha, sqAlpha) * cardAlpha;
    float3 outSrgb = linearToSrgb(outLin);
    return half4(half3(outSrgb * finalAlpha), half(finalAlpha));
}

/// Production SwiftUI `[[stitchable]]` `.layerEffect` shader for Dark-Mode Bayer Dither-Wave cards.
[[ stitchable ]] half4 ditherWaveTransition(
    float2 position,
    SwiftUI::Layer layer,
    float2 size,
    float displayScale,
    float cellPt,
    float cardRadiusPt,
    float2 btnCenterPt,
    float2 btnHalfPt,
    float btnRadiusPt,
    float progress,
    float paletteIndex,
    float layerMode
) {
    SwiftUILayerSampler src{ layer, size };
    return ditherWaveCore(
        position,
        src,
        src,
        size,
        displayScale,
        cellPt,
        cardRadiusPt,
        btnCenterPt,
        btnHalfPt,
        btnRadiusPt,
        progress,
        paletteIndex,
        int(round(layerMode))
    );
}

/// Standalone Metal compute kernel sharing the EXACT same `ditherWaveCore` function
/// for headless GPU optical testing and SwiftUI ImageRenderer parity verification.
kernel void ditherWaveTransitionKernel(
    texture2d<half, access::sample> texA [[texture(0)]],
    texture2d<half, access::sample> texB [[texture(1)]],
    texture2d<half, access::write> outTex [[texture(2)]],
    constant DitherWaveUniforms &u [[buffer(0)]],
    uint2 gid [[thread_position_in_grid]]
) {
    if (gid.x >= outTex.get_width() || gid.y >= outTex.get_height()) {
        return;
    }

    float safeScale = max(u.displayScale, 1.0f);
    float2 positionPt = (float2(gid) + 0.5f) / safeScale;

    ComputeTextureSampler srcA{ texA, u.size };
    ComputeTextureSampler srcB{ texB, u.size };

    half4 result = ditherWaveCore(
        positionPt,
        srcA,
        srcB,
        u.size,
        safeScale,
        u.cellPt,
        u.cardRadiusPt,
        u.btnCenterPt,
        u.btnHalfPt,
        u.btnRadiusPt,
        u.progress,
        u.paletteIndex,
        int(round(u.layerMode))
    );

    outTex.write(result, gid);
}
