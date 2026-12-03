// DitherWaveCardsView.swift
// Clean-room Swift 6 / SwiftUI (macOS 14+ & iOS 17+) implementation of
// Dark-Mode Bayer Chromatic Dither-Wave UI Cards (Boarding Pass, Deploy, Join Call).
//
// Features:
// - Metal [[stitchable]] `.layerEffect` (`ditherWaveTransition`) with simultaneous
//   State A (pinch + button Bayer dissolve + bulge) & State B (behind-wave L-gutter resolve)
// - Pure-SwiftUI `Canvas` fallback (`useMetal: false`) sharing pill-SDF + static 4x4 Bayer + sub-cell scale
// - `@Environment(\.accessibilityReduceMotion)` calm fallback (direct swap, zero distortion/wave)
// - Unified `Date().timeIntervalSinceReferenceDate` clock & deterministic `staggeredDemoProgress(at:cardIndex:)`
// - Full VoiceOver labels, hints, and `AccessibilityNotification.Announcement`

import Foundation
import Observation
import SwiftUI

// MARK: - Palettes & Design Tokens

/// Extracted forensic dark-mode UI tokens matching `#0A0A0A` canvas & `#181818` cards.
public enum DitherWaveTheme {
    public static let backdrop = Color(.sRGB, red: 10.0 / 255.0, green: 10.0 / 255.0, blue: 10.0 / 255.0, opacity: 1.0)
    public static let cardSurface = Color(.sRGB, red: 24.0 / 255.0, green: 24.0 / 255.0, blue: 24.0 / 255.0, opacity: 1.0)
    public static let insetPanel = Color(.sRGB, red: 37.0 / 255.0, green: 37.0 / 255.0, blue: 37.0 / 255.0, opacity: 1.0)
    public static let hairline = Color(.sRGB, red: 54.0 / 255.0, green: 54.0 / 255.0, blue: 54.0 / 255.0, opacity: 1.0)
    public static let ctaPrimaryFill = Color(.sRGB, red: 253.0 / 255.0, green: 253.0 / 255.0, blue: 253.0 / 255.0, opacity: 1.0)
    public static let ctaPrimaryText = Color(.sRGB, red: 17.0 / 255.0, green: 17.0 / 255.0, blue: 17.0 / 255.0, opacity: 1.0)
    public static let ctaSecondaryFill = Color(.sRGB, red: 53.0 / 255.0, green: 53.0 / 255.0, blue: 53.0 / 255.0, opacity: 1.0)
    public static let textPrimary = Color(.sRGB, red: 250.0 / 255.0, green: 250.0 / 255.0, blue: 250.0 / 255.0, opacity: 1.0)
    public static let textMuted = Color(.sRGB, red: 138.0 / 255.0, green: 138.0 / 255.0, blue: 138.0 / 255.0, opacity: 1.0)
    public static let liveGreen = Color(.sRGB, red: 74.0 / 255.0, green: 238.0 / 255.0, blue: 119.0 / 255.0, opacity: 1.0)
    public static let cardStroke = Color(.sRGB, red: 1.0, green: 1.0, blue: 1.0, opacity: 0.05)
}

/// Multi-stop chromatic wave ramps matching the 3 video cards (Lead -> Crest -> Trail).
public enum DitherWavePalette: Int, CaseIterable, Identifiable, Sendable {
    case prism = 0
    case sunset = 1
    case lagoon = 2

    public var id: Int { rawValue }

    public var displayName: String {
        switch self {
        case .prism: return "Prism"
        case .sunset: return "Sunset"
        case .lagoon: return "Lagoon"
        }
    }

    public var shaderIndex: Float { Float(rawValue) }

    /// 5-stop sRGB color tuples (Lead -> Crest -> Trail) matching `DitherWaveShader.metal`.
    public var stopsRGB: [(Double, Double, Double)] {
        switch self {
        case .prism:
            return [
                (194.0 / 255.0, 104.0 / 255.0,  42.0 / 255.0), // #C2682A Lead Amber
                (219.0 / 255.0,  38.0 / 255.0,  61.0 / 255.0), // #DB263D Crimson
                (184.0 / 255.0,  38.0 / 255.0, 132.0 / 255.0), // #B82684 Magenta
                (143.0 / 255.0,  35.0 / 255.0, 209.0 / 255.0), // #8F23D1 Orchid
                ( 97.0 / 255.0,  62.0 / 255.0, 231.0 / 255.0)  // #613EE7 Indigo
            ]
        case .sunset:
            return [
                (220.0 / 255.0,  30.0 / 255.0,  49.0 / 255.0), // #DC1E31 Lead Crimson
                (206.0 / 255.0,  59.0 / 255.0,  43.0 / 255.0), // #CE3B2B Scarlet
                (240.0 / 255.0, 200.0 / 255.0, 184.0 / 255.0), // #F0C8B8 Crest Peach
                (202.0 / 255.0, 106.0 / 255.0,  48.0 / 255.0), // #CA6A30 Tangerine
                (193.0 / 255.0, 169.0 / 255.0,  52.0 / 255.0)  // #C1A934 Warm Gold
            ]
        case .lagoon:
            return [
                (109.0 / 255.0, 102.0 / 255.0, 224.0 / 255.0), // #6D66E0 Iris Rim
                ( 66.0 / 255.0, 115.0 / 255.0, 184.0 / 255.0), // #4273B8 Cobalt
                ( 56.0 / 255.0, 164.0 / 255.0, 179.0 / 255.0), // #38A4B3 Lagoon
                ( 44.0 / 255.0, 174.0 / 255.0, 165.0 / 255.0), // #2CAEA5 Aqua
                ( 67.0 / 255.0, 172.0 / 255.0, 131.0 / 255.0)  // #43AC83 Trail Mint
            ]
        }
    }

    /// Interpolates the 5-stop chromatic ramp in IEC 61966-2-1 linear RGB, returning sRGB Color.
    public func color(at t: Double, coreHot: Double = 0.0) -> Color {
        let clamped = min(max(t, 0.0), 1.0) * 4.0
        let idx = min(Int(floor(clamped)), 3)
        let frac = clamped - Double(idx)
        let s0 = stopsRGB[idx]
        let s1 = stopsRGB[idx + 1]

        let rLin = Self.lerp(Self.srgbToLinear(s0.0), Self.srgbToLinear(s1.0), frac)
        let gLin = Self.lerp(Self.srgbToLinear(s0.1), Self.srgbToLinear(s1.1), frac)
        let bLin = Self.lerp(Self.srgbToLinear(s0.2), Self.srgbToLinear(s1.2), frac)

        let lift = min(max(coreHot, 0.0), 1.0) * 0.14
        let rOut = Self.linearToSrgb(Self.lerp(rLin, 1.0, lift))
        let gOut = Self.linearToSrgb(Self.lerp(gLin, 1.0, lift))
        let bOut = Self.linearToSrgb(Self.lerp(bLin, 1.0, lift))

        return Color(.sRGB, red: rOut, green: gOut, blue: bOut, opacity: 1.0)
    }

    private static func lerp(_ a: Double, _ b: Double, _ t: Double) -> Double {
        a + (b - a) * t
    }

    private static func srgbToLinear(_ c: Double) -> Double {
        let v = min(max(c, 0.0), 1.0)
        return v <= 0.04045 ? (v / 12.92) : pow((v + 0.055) / 1.055, 2.4)
    }

    private static func linearToSrgb(_ c: Double) -> Double {
        let v = min(max(c, 0.0), 1.0)
        return v <= 0.0031308 ? (v * 12.92) : (1.055 * pow(v, 1.0 / 2.4) - 0.055)
    }
}

// MARK: - Transition Phases, Geometry & Controller

/// Semantic phase classification across the normalized `[0, 1]` transition timeline.
public enum DitherWavePhase: String, Sendable {
    case idleA
    case pressIn
    case gatherPinch
    case waveSweep
    case rimSettle
    case settledB
}

/// Per-card layout & pill-SDF geometry in card-local SwiftUI points.
public struct DitherWaveCardMetrics: Sendable, Equatable {
    public let size: CGSize
    public let cornerRadius: CGFloat
    public let buttonCenter: CGPoint
    public let buttonHalfSize: CGSize
    public let buttonRadius: CGFloat

    public init(
        size: CGSize,
        cornerRadius: CGFloat,
        buttonCenter: CGPoint,
        buttonHalfSize: CGSize,
        buttonRadius: CGFloat
    ) {
        self.size = size
        self.cornerRadius = cornerRadius
        self.buttonCenter = buttonCenter
        self.buttonHalfSize = buttonHalfSize
        self.buttonRadius = buttonRadius
    }

    public var buttonAnchorUnitPoint: UnitPoint {
        UnitPoint(
            x: size.width > 0 ? buttonCenter.x / size.width : 0.5,
            y: size.height > 0 ? buttonCenter.y / size.height : 0.85
        )
    }

    public static let boardingPass = DitherWaveCardMetrics(
        size: CGSize(width: 352, height: 400),
        cornerRadius: 24,
        buttonCenter: CGPoint(x: 176, y: 353),
        buttonHalfSize: CGSize(width: 152, height: 25),
        buttonRadius: 25
    )

    public static let deploy = DitherWaveCardMetrics(
        size: CGSize(width: 458, height: 306),
        cornerRadius: 24,
        buttonCenter: CGPoint(x: 229, y: 258),
        buttonHalfSize: CGSize(width: 207, height: 26),
        buttonRadius: 26
    )

    public static let joinCall = DitherWaveCardMetrics(
        size: CGSize(width: 458, height: 74),
        cornerRadius: 37,
        buttonCenter: CGPoint(x: 401, y: 37),
        buttonHalfSize: CGSize(width: 43, height: 23),
        buttonRadius: 23
    )
}

/// Manages unified `Date().timeIntervalSinceReferenceDate` transition clocks,
/// 4-phase press/gather/wave/rim kinematics, and deterministic 3-card video choreography.
@MainActor
@Observable
public final class DitherWaveController {
    /// Total single-card transition duration (seconds):
    /// press-in (~0.34s), gather/pinch (~0.58s), wave sweep (~0.72s), long rim decay (~1.26s).
    public static let defaultDuration: TimeInterval = 2.40

    /// Video-matched stagger start offsets (seconds) for Card 0, Card 1, Card 2.
    public static let staggerOffsets: [TimeInterval] = [-0.10, 0.16, 0.42]

    public var isStateB: Bool
    public var triggerTimestamp: TimeInterval?
    public var transitionDuration: TimeInterval

    /// Deterministic progress override (used by timeline scrubbers and headless snapshot tests).
    public var overrideProgress: Double?

    public init(
        isStateB: Bool = false,
        transitionDuration: TimeInterval = DitherWaveController.defaultDuration,
        overrideProgress: Double? = nil
    ) {
        self.isStateB = isStateB
        self.triggerTimestamp = nil
        self.transitionDuration = transitionDuration
        self.overrideProgress = overrideProgress
    }

    /// Triggers State A -> State B (or resets back to State A when already settled).
    public func trigger(reduceMotion: Bool, announcement: String? = nil) {
        overrideProgress = nil
        if isStateB {
            isStateB = false
            triggerTimestamp = nil
            if let announcement {
                postAnnouncement(announcement)
            }
            return
        }

        isStateB = true
        if reduceMotion {
            triggerTimestamp = nil
        } else {
            triggerTimestamp = Date().timeIntervalSinceReferenceDate
        }
        if let announcement {
            postAnnouncement(announcement)
        }
    }

    /// Resets cleanly to State A rest.
    public func reset() {
        overrideProgress = nil
        isStateB = false
        triggerTimestamp = nil
    }

    /// Starts a card transition at a scheduled future/past offset relative to a shared showcase timestamp.
    public func trigger(atReferenceTimestamp referenceTime: TimeInterval, offset: TimeInterval, reduceMotion: Bool) {
        overrideProgress = nil
        isStateB = true
        if reduceMotion {
            triggerTimestamp = nil
        } else {
            triggerTimestamp = referenceTime + offset
        }
    }

    /// Clears `triggerTimestamp` once the transition completes so `TimelineView` pauses at 0 Hz idle
    /// while preserving `isStateB == true` (`progress == 1.0`).
    public func settleIfCompleted(
        matching start: TimeInterval,
        at referenceTimestamp: TimeInterval = Date().timeIntervalSinceReferenceDate
    ) {
        guard triggerTimestamp == start else { return }
        if referenceTimestamp >= start + transitionDuration {
            triggerTimestamp = nil
        }
    }

    /// Computes normalized transition progress `[0, 1]` at a unified reference timestamp (`Date().timeIntervalSinceReferenceDate`).
    public func progress(at referenceTimestamp: TimeInterval, reduceMotion: Bool) -> Double {
        if let fixed = overrideProgress {
            if reduceMotion {
                return fixed >= 0.5 ? 1.0 : 0.0
            }
            return min(max(fixed, 0.0), 1.0)
        }
        if reduceMotion {
            return isStateB ? 1.0 : 0.0
        }
        guard let start = triggerTimestamp else {
            return isStateB ? 1.0 : 0.0
        }
        let elapsed = referenceTimestamp - start
        if elapsed <= 0.0 {
            return 0.0
        }
        return min(max(elapsed / max(transitionDuration, 0.001), 0.0), 1.0)
    }

    /// Whether the card currently needs active per-frame GPU/Canvas animation.
    public func isAnimating(at referenceTimestamp: TimeInterval, reduceMotion: Bool) -> Bool {
        if reduceMotion { return false }
        let p = progress(at: referenceTimestamp, reduceMotion: false)
        return p > 0.0001 && p < 0.9999
    }

    /// Tactile button-anchored press-in curve (`0.983x` minimum at `progress = 0.07`, returning to `1.0` at `0.14`).
    public static func pressScale(for progress: Double, reduceMotion: Bool) -> CGFloat {
        guard !reduceMotion, progress > 0.0, progress < 0.14 else {
            return 1.0
        }
        let s = 1.0 - 0.017 * sin(.pi * progress / 0.14)
        return CGFloat(s)
    }

    /// Semantic phase classification for telemetry and tests.
    public static func phase(for progress: Double) -> DitherWavePhase {
        if progress <= 0.0001 { return .idleA }
        if progress < 0.08 { return .pressIn }
        if progress < 0.22 { return .gatherPinch }
        if progress < 0.52 { return .waveSweep }
        if progress < 0.9999 { return .rimSettle }
        return .settledB
    }

    /// Deterministic 3-card video choreography driver matching the staggered timeline
    /// (`Boarding Pass` -> `+0.16s Deploy` -> `+0.42s Join Call`).
    public static func staggeredDemoProgress(
        at elapsed: TimeInterval,
        cardIndex: Int,
        duration: TimeInterval = defaultDuration
    ) -> Double {
        let clampedIdx = min(max(cardIndex, 0), staggerOffsets.count - 1)
        let localElapsed = elapsed - staggerOffsets[clampedIdx]
        return min(max(localElapsed / max(duration, 0.001), 0.0), 1.0)
    }

    private func postAnnouncement(_ text: String) {
        let notification = AccessibilityNotification.Announcement(text)
        notification.post()
    }
}

// MARK: - Authentic 5x7 Dot-Matrix Glyphs, Pixel Icons & Pixel Barcode

/// Authentic `5x7` dot-matrix glyph display matching the `4.0 pt` LED lattice (`3pt` fill + `1pt` gutter).
public struct DotMatrixText: View {
    public let text: String
    public let cellPitch: CGFloat
    public let fillRatio: CGFloat
    public let color: Color

    public init(
        _ text: String,
        cellPitch: CGFloat = 4.0,
        fillRatio: CGFloat = 0.72,
        color: Color = DitherWaveTheme.textPrimary
    ) {
        self.text = text
        self.cellPitch = cellPitch
        self.fillRatio = fillRatio
        self.color = color
    }

    // Exact 5x7 dot-matrix glyphs verified from `crop_card0_digits_grid_f001.png` (note diagonal slash in `0`).
    private static let glyphs: [Character: [String]] = [
        "0": [
            ".###.",
            "#...#",
            "#..##",
            "#.#.#",
            "##..#",
            "#...#",
            ".###."
        ],
        "1": [
            "..#..",
            ".##..",
            "..#..",
            "..#..",
            "..#..",
            "..#..",
            ".###."
        ],
        "2": [
            ".###.",
            "#...#",
            "....#",
            "..##.",
            ".#...",
            "#....",
            "#####"
        ],
        "3": [
            ".###.",
            "#...#",
            "....#",
            "..##.",
            "....#",
            "#...#",
            ".###."
        ],
        "4": [
            "...#.",
            "..##.",
            ".#.#.",
            "#..#.",
            "#####",
            "...#.",
            "...#."
        ],
        "5": [
            "#####",
            "#....",
            "####.",
            "....#",
            "....#",
            "#...#",
            ".###."
        ],
        "6": [
            ".###.",
            "#....",
            "####.",
            "#...#",
            "#...#",
            "#...#",
            ".###."
        ],
        "7": [
            "#####",
            "....#",
            "...#.",
            "..#..",
            ".#...",
            ".#...",
            ".#..."
        ],
        "8": [
            ".###.",
            "#...#",
            "#...#",
            ".###.",
            "#...#",
            "#...#",
            ".###."
        ],
        "9": [
            ".###.",
            "#...#",
            "#...#",
            ".####",
            "....#",
            "...#.",
            ".##.."
        ],
        ":": [
            ".",
            ".",
            "#",
            ".",
            "#",
            ".",
            "."
        ],
        ".": [
            ".",
            ".",
            ".",
            ".",
            ".",
            ".",
            "#"
        ]
    ]

    private var totalColumns: Int {
        let chars = Array(text)
        var cols = 0
        for (idx, ch) in chars.enumerated() {
            let width = Self.glyphs[ch]?.first?.count ?? 3
            cols += width
            if idx < chars.count - 1 {
                cols += 1
            }
        }
        return max(cols, 1)
    }

    public var body: some View {
        let width = CGFloat(totalColumns) * cellPitch
        let height = 7.0 * cellPitch
        Canvas { ctx, _ in
            let side = cellPitch * fillRatio
            let chars = Array(text)
            var colOffset = 0
            for ch in chars {
                guard let rows = Self.glyphs[ch] else {
                    colOffset += 4
                    continue
                }
                let glyphWidth = rows.first?.count ?? 0
                for (rIdx, rowStr) in rows.enumerated() {
                    for (cIdx, bit) in rowStr.enumerated() where bit == "#" {
                        let rect = CGRect(
                            x: CGFloat(colOffset + cIdx) * cellPitch,
                            y: CGFloat(rIdx) * cellPitch,
                            width: side,
                            height: side
                        )
                        ctx.fill(Path(rect), with: .color(color))
                    }
                }
                colOffset += glyphWidth + 1
            }
        }
        .frame(width: width, height: height)
        .accessibilityLabel(text)
    }
}

/// Authentic `9x9` dot-matrix live-green checkmark disc (`#4AEE77`, Card 0 State B).
public struct PixelCheckmarkDisc: View {
    public let cellPitch: CGFloat

    public init(cellPitch: CGFloat = 4.0) {
        self.cellPitch = cellPitch
    }

    private static let pattern: [String] = [
        "..#####..",
        ".#######.",
        "#######.#",
        "######.##",
        "##.###.##",
        "###.#.###",
        "####.####",
        ".#######.",
        "..#####.."
    ]

    public var body: some View {
        let sidePx = 9.0 * cellPitch
        Canvas { ctx, _ in
            let dot = cellPitch * 0.75
            for (r, row) in Self.pattern.enumerated() {
                for (c, ch) in row.enumerated() where ch == "#" {
                    let rect = CGRect(
                        x: CGFloat(c) * cellPitch,
                        y: CGFloat(r) * cellPitch,
                        width: dot,
                        height: dot
                    )
                    ctx.fill(Path(rect), with: .color(DitherWaveTheme.liveGreen))
                }
            }
        }
        .frame(width: sidePx, height: sidePx)
        .accessibilityHidden(true)
    }
}

/// Authentic `5x5` dot-matrix live-green sparkle badge (`#4AEE77`, Card 1 State B).
public struct PixelSparkleBadge: View {
    public let cellPitch: CGFloat

    public init(cellPitch: CGFloat = 3.0) {
        self.cellPitch = cellPitch
    }

    private static let pattern: [String] = [
        "..#..",
        "..#..",
        "##.##",
        "..#..",
        "..#.."
    ]

    public var body: some View {
        let sidePx = 5.0 * cellPitch
        Canvas { ctx, _ in
            let dot = cellPitch * 0.78
            for (r, row) in Self.pattern.enumerated() {
                for (c, ch) in row.enumerated() where ch == "#" {
                    let rect = CGRect(
                        x: CGFloat(c) * cellPitch,
                        y: CGFloat(r) * cellPitch,
                        width: dot,
                        height: dot
                    )
                    ctx.fill(Path(rect), with: .color(DitherWaveTheme.liveGreen))
                }
            }
        }
        .frame(width: sidePx, height: sidePx)
        .accessibilityHidden(true)
    }
}

/// Crisp vector airplane silhouette pointing straight upward (Card 0 State A).
public struct AirplaneIcon: View {
    public var body: some View {
        Image(systemName: "airplane")
            .font(.system(size: 30, weight: .semibold))
            .rotationEffect(.degrees(-90))
            .foregroundStyle(DitherWaveTheme.textPrimary)
            .frame(width: 36, height: 36)
            .accessibilityHidden(true)
    }
}

/// Authentic pixel-grid boarding pass barcode aligned to the `4.0 pt` LED lattice (Card 0 State B).
public struct PixelBarcodeView: View {
    public let cellPitch: CGFloat

    public init(cellPitch: CGFloat = 4.0) {
        self.cellPitch = cellPitch
    }

    private static let rows: [String] = [
        "###.#.#...#.#..##..###.#..##..#..##..###.#..#..###.#.#.#",
        "###.#.#..##..#.#...##..##..#.##..#..##...##.#..###.#.#.#",
        "###.#.#...##.#..##..#.##..##..#.##...##.#..##..###.#.#.#",
        "###.#.#..#..##.#..###..#.##..#..##.##..#.##....###.#.#.#",
        "###.#.#..##.#..##...##.#..#.##.##..#..##..#.#..###.#.#.#",
        "###.#.#...#..##..##..#.##..#..##.#..##..##..#..###.#.#.#",
        "###.#.#..##.#..#..###.#..##.#..#..##.#..#.##...###.#.#.#",
        "###.#.#...##..##.#..#..##..##.#..##..#.##..#...###.#.#.#",
        "###.#.#..#..##..#.##..##.#..#..##..##.#..##.#..###.#.#.#",
        "###.#.#...##.#..##..#.##..##..#.##..#..##..#...###.#.#.#"
    ]

    public var body: some View {
        let cols = Self.rows.first?.count ?? 56
        let height = CGFloat(Self.rows.count) * cellPitch
        Canvas { ctx, size in
            let pitchX = min(cellPitch, size.width / CGFloat(cols))
            let sideX = pitchX * 0.74
            let sideY = cellPitch * 0.74
            let totalW = CGFloat(cols) * pitchX
            let startX = (size.width - totalW) * 0.5

            for (r, row) in Self.rows.enumerated() {
                for (c, ch) in row.enumerated() where ch == "#" {
                    let rect = CGRect(
                        x: startX + CGFloat(c) * pitchX,
                        y: CGFloat(r) * cellPitch,
                        width: sideX,
                        height: sideY
                    )
                    ctx.fill(Path(rect), with: .color(DitherWaveTheme.textPrimary))
                }
            }
        }
        .frame(height: height)
        .accessibilityLabel("Boarding pass barcode")
    }
}

/// Stylized vector portrait avatar for Card 2 (`Join Call`).
public struct StylizedAvatarView: View {
    public let index: Int

    public init(index: Int) {
        self.index = index
    }

    public var body: some View {
        let bgColors: [Color] = [
            Color(.sRGB, red: 0.28, green: 0.23, blue: 0.20, opacity: 1.0),
            Color(.sRGB, red: 0.72, green: 0.77, blue: 0.86, opacity: 1.0),
            Color(.sRGB, red: 0.25, green: 0.34, blue: 0.24, opacity: 1.0),
            Color(.sRGB, red: 0.76, green: 0.72, blue: 0.66, opacity: 1.0)
        ]
        let skinColors: [Color] = [
            Color(.sRGB, red: 0.90, green: 0.74, blue: 0.63, opacity: 1.0),
            Color(.sRGB, red: 0.87, green: 0.67, blue: 0.56, opacity: 1.0),
            Color(.sRGB, red: 0.93, green: 0.80, blue: 0.70, opacity: 1.0),
            Color(.sRGB, red: 0.78, green: 0.58, blue: 0.45, opacity: 1.0)
        ]
        let hairColors: [Color] = [
            Color(.sRGB, red: 0.12, green: 0.10, blue: 0.09, opacity: 1.0),
            Color(.sRGB, red: 0.26, green: 0.20, blue: 0.16, opacity: 1.0),
            Color(.sRGB, red: 0.83, green: 0.75, blue: 0.56, opacity: 1.0),
            Color(.sRGB, red: 0.14, green: 0.12, blue: 0.11, opacity: 1.0)
        ]
        let shirtColors: [Color] = [
            Color(.sRGB, red: 0.15, green: 0.16, blue: 0.18, opacity: 1.0),
            Color(.sRGB, red: 0.34, green: 0.48, blue: 0.68, opacity: 1.0),
            Color(.sRGB, red: 0.18, green: 0.20, blue: 0.22, opacity: 1.0),
            Color(.sRGB, red: 0.11, green: 0.11, blue: 0.12, opacity: 1.0)
        ]

        let i = abs(index) % 4
        ZStack {
            Circle().fill(bgColors[i])
            Canvas { ctx, size in
                let w = size.width
                let h = size.height
                // Shoulders
                let shoulders = Path(ellipseIn: CGRect(x: w * 0.10, y: h * 0.62, width: w * 0.80, height: h * 0.56))
                ctx.fill(shoulders, with: .color(shirtColors[i]))
                // Hair back (for longer styles)
                if i == 0 || i == 2 {
                    let hairBack = Path(ellipseIn: CGRect(x: w * 0.18, y: h * 0.12, width: w * 0.64, height: h * 0.62))
                    ctx.fill(hairBack, with: .color(hairColors[i]))
                }
                // Neck & Head
                let head = Path(ellipseIn: CGRect(x: w * 0.28, y: h * 0.20, width: w * 0.44, height: h * 0.48))
                ctx.fill(head, with: .color(skinColors[i]))
                // Hair cap
                let hairCap = Path(ellipseIn: CGRect(x: w * 0.26, y: h * 0.14, width: w * 0.48, height: h * 0.24))
                ctx.fill(hairCap, with: .color(hairColors[i]))
                // Eyes
                let eyeL = Path(ellipseIn: CGRect(x: w * 0.39, y: h * 0.40, width: w * 0.06, height: h * 0.06))
                let eyeR = Path(ellipseIn: CGRect(x: w * 0.55, y: h * 0.40, width: w * 0.06, height: h * 0.06))
                ctx.fill(eyeL, with: .color(Color(.sRGB, red: 0.14, green: 0.12, blue: 0.12, opacity: 0.85)))
                ctx.fill(eyeR, with: .color(Color(.sRGB, red: 0.14, green: 0.12, blue: 0.12, opacity: 0.85)))
            }
        }
        .frame(width: 36, height: 36)
        .clipShape(Circle())
        .overlay(Circle().stroke(DitherWaveTheme.cardSurface, lineWidth: 2))
        .accessibilityHidden(true)
    }
}

// MARK: - Pure-SwiftUI Canvas Fallback (useMetal: false)

/// Pure-SwiftUI `Canvas` fallback rendering the exact expanding button-pill SDF (`sdRoundedBox`),
/// canonical static `4x4` Bayer matrix, soft-threshold sub-cell scaling (`0 -> 100%`),
/// 3 chromatic palettes, and smooth exponential 1-cell perimeter rim glow decay (zero snap).
public struct DitherWaveCanvasOverlay: View {
    public let metrics: DitherWaveCardMetrics
    public let palette: DitherWavePalette
    public let progress: Double
    public let cellPt: CGFloat

    public init(
        metrics: DitherWaveCardMetrics,
        palette: DitherWavePalette,
        progress: Double,
        cellPt: CGFloat = 4.0
    ) {
        self.metrics = metrics
        self.palette = palette
        self.progress = progress
        self.cellPt = cellPt
    }

    private static let bayer4: [Double] = [
         0,  8,  2, 10,
        12,  4, 14,  6,
         3, 11,  1,  9,
        15,  7, 13,  5
    ].map { ($0 + 0.5) / 16.0 }

    private static func sdRoundedBox(px: Double, py: Double, bx: Double, by: Double, r: Double) -> Double {
        let cr = min(r, min(bx, by))
        let qx = abs(px) - bx + cr
        let qy = abs(py) - by + cr
        let outDist = hypot(max(qx, 0.0), max(qy, 0.0))
        let inDist = min(max(qx, qy), 0.0)
        return outDist + inDist - cr
    }

    private static func smoothstep(_ edge0: Double, _ edge1: Double, _ x: Double) -> Double {
        let t = min(max((x - edge0) / (edge1 - edge0), 0.0), 1.0)
        return t * t * (3.0 - 2.0 * t)
    }

    public var body: some View {
        Canvas { ctx, size in
            let p = min(max(progress, 0.0), 1.0)
            guard p > 0.0001 && p < 0.9999 else { return }

            let pitch = Double(max(cellPt, 2.0))
            let fillRatio = 0.75
            let cols = Int(ceil(Double(size.width) / pitch))
            let rows = Int(ceil(Double(size.height) / pitch))

            let w = Double(size.width)
            let h = Double(size.height)
            let btnCx = Double(metrics.buttonCenter.x)
            let btnCy = Double(metrics.buttonCenter.y)
            let btnHx = Double(metrics.buttonHalfSize.width)
            let btnHy = Double(metrics.buttonHalfSize.height)
            let btnR = Double(metrics.buttonRadius)
            let cardR = Double(metrics.cornerRadius)

            let dTL = hypot(0.0 - btnCx, 0.0 - btnCy)
            let dTR = hypot(w - btnCx, 0.0 - btnCy)
            let dBL = hypot(0.0 - btnCx, h - btnCy)
            let dBR = hypot(w - btnCx, h - btnCy)
            let maxReach = max(max(dTL, dTR), max(dBL, dBR)) + pitch * 8.0

            let tGather = min(max((p - 0.04) / 0.24, 0.0), 1.0)
            let tWave = min(max((p - 0.22) / 0.32, 0.0), 1.0)
            let eWave = 1.0 - pow(1.0 - tWave, 1.85)
            let bandW = pitch * (12.0 + 5.5 * sin(tWave * .pi))
            let radius = (-bandW * 0.55) * (1.0 - eWave) + maxReach * eWave

            let waveDecay = 1.0 - Self.smoothstep(0.52, 0.90, p)
            let waveLaunch = Self.smoothstep(0.0, 0.08, tWave)
            let gatherSin = sin(tGather * .pi)
            let rimExp = exp(-max(p - 0.46, 0.0) * 3.4)
            let rimTaper = 1.0 - Self.smoothstep(0.86, 0.985, p)
            let rimDecay = rimExp * rimTaper

            let darkGutterColor = Color(.sRGB, red: 19.0 / 255.0, green: 19.0 / 255.0, blue: 19.0 / 255.0, opacity: 1.0)

            for r in 0..<rows {
                let cy = (Double(r) + 0.5) * pitch
                let normY = cy / max(h, 1.0)
                for c in 0..<cols {
                    let cx = (Double(c) + 0.5) * pitch
                    let sdCard = Self.sdRoundedBox(px: cx - 0.5 * w, py: cy - 0.5 * h, bx: 0.5 * w, by: 0.5 * h, r: cardR)
                    if sdCard > pitch * 0.5 { continue }

                    let toBx = cx - btnCx
                    let toBy = cy - btnCy
                    let theta = atan2(toBy, toBx)
                    let sdBtnPill = Self.sdRoundedBox(px: toBx, py: toBy, bx: btnHx * 0.45, by: btnHy * 0.45, r: btnR * 0.45)
                    let sdBtnExact = Self.sdRoundedBox(px: toBx, py: toBy, bx: btnHx, by: btnHy, r: btnR)
                    let wobbleW = Self.smoothstep(0.0, pitch * 6.0, max(sdBtnExact, 0.0))
                    let dWave = sdBtnPill + wobbleW * pitch * 1.1 * sin(3.0 * theta + p * 9.0) * sin(2.0 * theta - 1.2)
                    let s = dWave - radius

                    let b = Self.bayer4[(r & 3) * 4 + (c & 3)]

                    // Phase 1 button Bayer dissolve
                    if sdBtnExact <= 0.0 && tGather > 0.0 && s > 0.0 {
                        let keepThreshold = 1.0 - Self.smoothstep(0.0, 0.92, tGather)
                        if b > keepThreshold {
                            let cellRect = CGRect(x: Double(c) * pitch, y: Double(r) * pitch, width: pitch, height: pitch)
                            ctx.fill(Path(cellRect), with: .color(DitherWaveTheme.cardSurface))
                        }
                    }

                    let waveBand = exp(-pow(s / (bandW * 0.62), 2.0)) * waveLaunch * waveDecay
                    let outsidePill = Self.smoothstep(-pitch * 0.5, pitch * 3.0, sdBtnExact)
                    let gatherHalo = exp(-max(sdBtnExact, 0.0) / (pitch * 8.0)) * outsidePill * pow(tGather, 1.3) * gatherSin * 0.58
                    let dInward = max(-sdCard, 0.0)
                    let rimReached = Self.smoothstep(-bandW * 0.40, bandW * 0.55, radius - dWave)
                    let outerRing = dInward <= pitch * 1.15 ? 1.0 : 0.0
                    let rimBoost = (outerRing * 1.48 + exp(-dInward / (pitch * 5.2)) * 0.52) * rimReached * rimDecay

                    let energy = min(max(waveBand * 1.38 + gatherHalo + rimBoost, 0.0), 1.45)
                    let cellScale = Self.smoothstep(0.0, 0.14, energy - b)
                    if cellScale <= 0.02 { continue }

                    let darkCover = min(max(waveBand * 1.2 + rimBoost * 0.58, 0.0), 1.0) * 0.65
                    if darkCover > 0.04 {
                        let gutterRect = CGRect(x: Double(c) * pitch, y: Double(r) * pitch, width: pitch, height: pitch)
                        ctx.fill(Path(gutterRect), with: .color(darkGutterColor.opacity(darkCover)))
                    }

                    let normX = cx / max(w, 1.0)
                    let radialU = min(max(0.5 - s / (bandW * 1.6) + (normX - 0.5) * 0.38, 0.0), 1.0)
                    let spatialU = min(max(0.15 + normX * 0.70 + (normY - 0.5) * 0.25, 0.0), 1.0)
                    let rimDom = min(max(rimBoost / max(waveBand * 1.38 + rimBoost + 1e-4, 1e-4), 0.0), 1.0)
                    let rimBlend = rimDom * Self.smoothstep(0.40, 0.54, p)
                    let rampU = radialU + (spatialU - radialU) * rimBlend

                    let coreHot = Self.smoothstep(0.92, 1.35, waveBand * 1.38)
                    let fillSide = pitch * fillRatio * cellScale
                    let centerOff = pitch * 0.5 * fillRatio
                    let sqRect = CGRect(
                        x: Double(c) * pitch + centerOff - fillSide * 0.5,
                        y: Double(r) * pitch + centerOff - fillSide * 0.5,
                        width: fillSide,
                        height: fillSide
                    )
                    let alpha = min(max(energy * 1.15, 0.0), 1.0)
                    ctx.fill(Path(sqRect), with: .color(palette.color(at: rampU, coreHot: coreHot).opacity(alpha)))
                }
            }
        }
        .allowsHitTesting(false)
    }
}

// MARK: - Reusable Dither-Wave Card Container

/// Wraps State A and State B views in the exact 4-phase Dither-Wave transition pipeline
/// with Metal `.layerEffect` (default), pure-SwiftUI `Canvas` fallback (`useMetal: false`),
/// and Reduce Motion calm fallback.
public struct DitherWaveCardContainer<ContentA: View, ContentB: View>: View {
    @Environment(\.displayScale) private var displayScale
    @Environment(\.accessibilityReduceMotion) private var envReduceMotion

    public let metrics: DitherWaveCardMetrics
    public let palette: DitherWavePalette
    public let controller: DitherWaveController
    public let cellPt: CGFloat
    public let useMetal: Bool
    public let forceReduceMotion: Bool
    public let shaderLibrary: ShaderLibrary
    @ViewBuilder public let contentA: () -> ContentA
    @ViewBuilder public let contentB: () -> ContentB

    public init(
        metrics: DitherWaveCardMetrics,
        palette: DitherWavePalette,
        controller: DitherWaveController,
        cellPt: CGFloat = 4.0,
        useMetal: Bool = true,
        forceReduceMotion: Bool = false,
        shaderLibrary: ShaderLibrary = .default,
        @ViewBuilder contentA: @escaping () -> ContentA,
        @ViewBuilder contentB: @escaping () -> ContentB
    ) {
        self.metrics = metrics
        self.palette = palette
        self.controller = controller
        self.cellPt = cellPt
        self.useMetal = useMetal
        self.forceReduceMotion = forceReduceMotion
        self.shaderLibrary = shaderLibrary
        self.contentA = contentA
        self.contentB = contentB
    }

    private var effectiveReduceMotion: Bool {
        envReduceMotion || forceReduceMotion
    }

    public var body: some View {
        let paused = effectiveReduceMotion || controller.overrideProgress != nil || controller.triggerTimestamp == nil
        TimelineView(.animation(paused: paused)) { timeline in
            let now = timeline.date.timeIntervalSinceReferenceDate
            let p = controller.progress(at: now, reduceMotion: effectiveReduceMotion)
            let isAnimating = !effectiveReduceMotion && p > 0.0001 && p < 0.9999
            let pressScale = DitherWaveController.pressScale(for: p, reduceMotion: effectiveReduceMotion)

            cardContent(progress: p, isAnimating: isAnimating)
                .frame(width: metrics.size.width, height: metrics.size.height)
                .clipShape(RoundedRectangle(cornerRadius: metrics.cornerRadius, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: metrics.cornerRadius, style: .continuous)
                        .stroke(DitherWaveTheme.cardStroke, lineWidth: 1)
                )
                .scaleEffect(pressScale, anchor: metrics.buttonAnchorUnitPoint)
        }
        .task(id: controller.triggerTimestamp) {
            guard let start = controller.triggerTimestamp, !effectiveReduceMotion else { return }
            let remaining = (start + controller.transitionDuration) - Date().timeIntervalSinceReferenceDate
            if remaining > 0.0 {
                try? await Task.sleep(for: .seconds(remaining + 0.05))
            }
            guard !Task.isCancelled else { return }
            controller.settleIfCompleted(matching: start)
        }
    }

    @ViewBuilder
    private func cardContent(progress p: Double, isAnimating: Bool) -> some View {
        if !isAnimating {
            if p >= 0.5 {
                cardSurface { contentB() }
            } else {
                cardSurface { contentA() }
            }
        } else if useMetal {
            // Simultaneous dual-layer Metal `.layerEffect` transition:
            // Flatten each state subtree into a unified single-backing card layer via `.drawingGroup(opaque: true)`
            // before `.layerEffect` so cross-subview UV pinch/bulge dispersion samples across the entire card seamlessly.
            // Bottom layer (`layerMode = 2`): State B resolves cleanly out of L-gutter pixel grid behind the crest.
            // Top layer (`layerMode = 1`): State A pinches/bulges/dissolves ahead of the crest + composites the chromatic Bayer wave & 1-cell rim.
            ZStack {
                cardSurface { contentB() }
                    .drawingGroup(opaque: true)
                    .layerEffect(
                        makeShader(progress: p, layerMode: 2.0),
                        maxSampleOffset: CGSize(width: 32, height: 32),
                        isEnabled: true
                    )

                cardSurface { contentA() }
                    .drawingGroup(opaque: true)
                    .layerEffect(
                        makeShader(progress: p, layerMode: 1.0),
                        maxSampleOffset: CGSize(width: 32, height: 32),
                        isEnabled: true
                    )
            }
        } else {
            // Pure-SwiftUI Canvas fallback (`useMetal: false`)
            ZStack {
                if p >= 0.32 {
                    cardSurface { contentB() }
                } else {
                    cardSurface { contentA() }
                }
                DitherWaveCanvasOverlay(
                    metrics: metrics,
                    palette: palette,
                    progress: p,
                    cellPt: cellPt
                )
            }
        }
    }

    private func cardSurface<Inner: View>(@ViewBuilder _ inner: () -> Inner) -> some View {
        inner()
            .frame(width: metrics.size.width, height: metrics.size.height)
            .background(DitherWaveTheme.cardSurface)
    }

    private func makeShader(progress: Double, layerMode: Float) -> Shader {
        shaderLibrary.ditherWaveTransition(
            .float2(metrics.size),
            .float(Float(displayScale)),
            .float(Float(cellPt)),
            .float(Float(metrics.cornerRadius)),
            .float2(metrics.buttonCenter),
            .float2(metrics.buttonHalfSize),
            .float(Float(metrics.buttonRadius)),
            .float(Float(progress)),
            .float(palette.shaderIndex),
            .float(layerMode)
        )
    }
}

// MARK: - Card 0: Boarding Pass (`Prism` Palette)

public struct BoardingPassCard: View {
    @Environment(\.accessibilityReduceMotion) private var envReduceMotion

    public let controller: DitherWaveController
    public let palette: DitherWavePalette
    public let useMetal: Bool
    public let forceReduceMotion: Bool
    public let shaderLibrary: ShaderLibrary

    public init(
        controller: DitherWaveController,
        palette: DitherWavePalette = .prism,
        useMetal: Bool = true,
        forceReduceMotion: Bool = false,
        shaderLibrary: ShaderLibrary = .default
    ) {
        self.controller = controller
        self.palette = palette
        self.useMetal = useMetal
        self.forceReduceMotion = forceReduceMotion
        self.shaderLibrary = shaderLibrary
    }

    public var body: some View {
        DitherWaveCardContainer(
            metrics: .boardingPass,
            palette: palette,
            controller: controller,
            useMetal: useMetal,
            forceReduceMotion: forceReduceMotion,
            shaderLibrary: shaderLibrary,
            contentA: { stateA },
            contentB: { stateB }
        )
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Flight TP 209 Boarding Pass")
    }

    private var stateA: some View {
        VStack(spacing: 0) {
            Spacer().frame(height: 24)
            AirplaneIcon()
            Spacer().frame(height: 12)

            Text("TP 209 · Lisbon to New York")
                .font(.system(size: 13.5, weight: .regular))
                .foregroundStyle(DitherWaveTheme.textMuted)

            Spacer().frame(height: 10)

            HStack(alignment: .lastTextBaseline, spacing: 8) {
                DotMatrixText("08:40", cellPitch: 4.0)
                Text("departs")
                    .font(.system(size: 15, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }

            Spacer().frame(height: 18)

            VStack(spacing: 0) {
                infoRow(label: "Passenger", value: "Ana Ribeiro")
                Divider().overlay(DitherWaveTheme.hairline)
                infoRow(label: "Seat", value: "14A · Window")
                Divider().overlay(DitherWaveTheme.hairline)
                infoRow(label: "Bags", value: "1 cabin · 1 checked")
            }
            .padding(.horizontal, 16)
            .background(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .fill(DitherWaveTheme.insetPanel)
            )
            .padding(.horizontal, 24)

            Spacer(minLength: 14)

            Button {
                controller.trigger(
                    reduceMotion: envReduceMotion || forceReduceMotion,
                    announcement: "Check-in confirmed. Boarding pass ready for Gate B12, Seat 14A."
                )
            } label: {
                Text("Confirm check-in")
                    .font(.system(size: 15.5, weight: .semibold))
                    .foregroundStyle(DitherWaveTheme.ctaPrimaryText)
                    .frame(width: 304, height: 50)
                    .background(Capsule().fill(DitherWaveTheme.ctaPrimaryFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Confirm check-in")
            .accessibilityHint("Confirms flight TP 209 check-in and reveals your boarding pass")
            .padding(.bottom, 22)
        }
    }

    private var stateB: some View {
        VStack(spacing: 0) {
            Spacer().frame(height: 22)
            PixelCheckmarkDisc(cellPitch: 4.0)
            Spacer().frame(height: 12)

            Text("Boarding pass · Ana Ribeiro")
                .font(.system(size: 13.5, weight: .regular))
                .foregroundStyle(DitherWaveTheme.textMuted)

            Spacer().frame(height: 10)

            HStack(alignment: .lastTextBaseline, spacing: 8) {
                DotMatrixText("08:05", cellPitch: 4.0)
                Text("boarding")
                    .font(.system(size: 15, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }

            Spacer().frame(height: 18)

            VStack(spacing: 14) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Gate")
                            .font(.system(size: 12.5))
                            .foregroundStyle(DitherWaveTheme.textMuted)
                        Text("B12")
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundStyle(DitherWaveTheme.textPrimary)
                    }
                    Spacer()
                    VStack(alignment: .center, spacing: 4) {
                        Text("Seat")
                            .font(.system(size: 12.5))
                            .foregroundStyle(DitherWaveTheme.textMuted)
                        Text("14A")
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundStyle(DitherWaveTheme.textPrimary)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 4) {
                        Text("Group")
                            .font(.system(size: 12.5))
                            .foregroundStyle(DitherWaveTheme.textMuted)
                        Text("3")
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundStyle(DitherWaveTheme.textPrimary)
                    }
                }

                PixelBarcodeView(cellPitch: 4.0)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .fill(DitherWaveTheme.insetPanel)
            )
            .padding(.horizontal, 24)

            Spacer(minLength: 14)

            Button {
                controller.trigger(
                    reduceMotion: envReduceMotion || forceReduceMotion,
                    announcement: "Reset boarding pass preview."
                )
            } label: {
                Text("Add to Wallet")
                    .font(.system(size: 15.5, weight: .medium))
                    .foregroundStyle(DitherWaveTheme.textPrimary)
                    .frame(width: 304, height: 50)
                    .background(Capsule().fill(DitherWaveTheme.ctaSecondaryFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Add to Wallet")
            .accessibilityHint("Adds boarding pass to Wallet or resets preview")
            .padding(.bottom, 22)
        }
    }

    private func infoRow(label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 14, weight: .regular))
                .foregroundStyle(DitherWaveTheme.textMuted)
            Spacer()
            Text(value)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(DitherWaveTheme.textPrimary)
        }
        .frame(height: 41)
    }
}

// MARK: - Card 1: Deploy to Production (`Sunset` Palette)

public struct DeployCard: View {
    @Environment(\.accessibilityReduceMotion) private var envReduceMotion

    public let controller: DitherWaveController
    public let palette: DitherWavePalette
    public let useMetal: Bool
    public let forceReduceMotion: Bool
    public let shaderLibrary: ShaderLibrary

    public init(
        controller: DitherWaveController,
        palette: DitherWavePalette = .sunset,
        useMetal: Bool = true,
        forceReduceMotion: Bool = false,
        shaderLibrary: ShaderLibrary = .default
    ) {
        self.controller = controller
        self.palette = palette
        self.useMetal = useMetal
        self.forceReduceMotion = forceReduceMotion
        self.shaderLibrary = shaderLibrary
    }

    public var body: some View {
        DitherWaveCardContainer(
            metrics: .deploy,
            palette: palette,
            controller: controller,
            useMetal: useMetal,
            forceReduceMotion: forceReduceMotion,
            shaderLibrary: shaderLibrary,
            contentA: { stateA },
            contentB: { stateB }
        )
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Deploy acme-web 2.5.0")
    }

    private var stateA: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Deploy to production")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(DitherWaveTheme.textPrimary)
                Spacer()
                Text("acme-web")
                    .font(.system(size: 14, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }
            .padding(.horizontal, 22)
            .padding(.top, 22)

            Spacer().frame(height: 20)

            HStack(alignment: .lastTextBaseline, spacing: 10) {
                DotMatrixText("2.5.0", cellPitch: 4.0)
                Text("new release")
                    .font(.system(size: 15, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }

            Spacer().frame(height: 20)

            VStack(spacing: 0) {
                deployRow(label: "Changes", value: "12 commits from main")
                Divider().overlay(DitherWaveTheme.hairline)
                deployRow(label: "Checks", value: "24 of 24 passed")
            }
            .padding(.horizontal, 16)
            .background(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .fill(DitherWaveTheme.insetPanel)
            )
            .padding(.horizontal, 22)

            Spacer(minLength: 14)

            Button {
                controller.trigger(
                    reduceMotion: envReduceMotion || forceReduceMotion,
                    announcement: "Release 2.5.0 is now live in production for 100 percent of users."
                )
            } label: {
                Text("Deploy 2.5.0")
                    .font(.system(size: 15.5, weight: .semibold))
                    .foregroundStyle(DitherWaveTheme.ctaPrimaryText)
                    .frame(width: 414, height: 52)
                    .background(Capsule().fill(DitherWaveTheme.ctaPrimaryFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Deploy 2.5.0")
            .accessibilityHint("Deploys acme-web release 2.5.0 to production")
            .padding(.bottom, 22)
        }
    }

    private var stateB: some View {
        VStack(spacing: 0) {
            HStack {
                HStack(spacing: 8) {
                    PixelSparkleBadge(cellPitch: 3.0)
                    Text("Live in production")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(DitherWaveTheme.textPrimary)
                }
                Spacer()
                Text("Took 38 s")
                    .font(.system(size: 14, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }
            .padding(.horizontal, 22)
            .padding(.top, 22)

            Spacer().frame(height: 20)

            HStack(alignment: .lastTextBaseline, spacing: 10) {
                DotMatrixText("2.5.0", cellPitch: 4.0)
                Text("is live")
                    .font(.system(size: 15, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }

            Spacer().frame(height: 20)

            VStack(spacing: 0) {
                deployRow(label: "Users on it", value: "100%")
                Divider().overlay(DitherWaveTheme.hairline)
                deployRow(label: "Rollback", value: "2.4.3, one click")
            }
            .padding(.horizontal, 16)
            .background(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .fill(DitherWaveTheme.insetPanel)
            )
            .padding(.horizontal, 22)

            Spacer(minLength: 14)

            Button {
                controller.trigger(
                    reduceMotion: envReduceMotion || forceReduceMotion,
                    announcement: "Reset deployment preview."
                )
            } label: {
                Text("Open site")
                    .font(.system(size: 15.5, weight: .medium))
                    .foregroundStyle(DitherWaveTheme.textPrimary)
                    .frame(width: 414, height: 52)
                    .background(Capsule().fill(DitherWaveTheme.ctaSecondaryFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Open site")
            .accessibilityHint("Opens live production site or resets preview")
            .padding(.bottom, 22)
        }
    }

    private func deployRow(label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 14, weight: .regular))
                .foregroundStyle(DitherWaveTheme.textMuted)
            Spacer()
            Text(value)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(DitherWaveTheme.textPrimary)
        }
        .frame(height: 44)
    }
}

// MARK: - Card 2: Join Call (`Lagoon` Palette)

public struct JoinCallCard: View {
    @Environment(\.accessibilityReduceMotion) private var envReduceMotion

    public let controller: DitherWaveController
    public let palette: DitherWavePalette
    public let useMetal: Bool
    public let forceReduceMotion: Bool
    public let shaderLibrary: ShaderLibrary

    public init(
        controller: DitherWaveController,
        palette: DitherWavePalette = .lagoon,
        useMetal: Bool = true,
        forceReduceMotion: Bool = false,
        shaderLibrary: ShaderLibrary = .default
    ) {
        self.controller = controller
        self.palette = palette
        self.useMetal = useMetal
        self.forceReduceMotion = forceReduceMotion
        self.shaderLibrary = shaderLibrary
    }

    public var body: some View {
        DitherWaveCardContainer(
            metrics: .joinCall,
            palette: palette,
            controller: controller,
            useMetal: useMetal,
            forceReduceMotion: forceReduceMotion,
            shaderLibrary: shaderLibrary,
            contentA: { stateA },
            contentB: { stateB }
        )
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Design review call")
    }

    private var stateA: some View {
        HStack(spacing: 14) {
            HStack(spacing: -11) {
                StylizedAvatarView(index: 0)
                StylizedAvatarView(index: 1)
                StylizedAvatarView(index: 2)
            }
            .padding(.leading, 18)

            VStack(alignment: .leading, spacing: 2) {
                Text("Design review")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(DitherWaveTheme.textPrimary)
                Text("Mia, Leo and Ana waiting")
                    .font(.system(size: 13, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }

            Spacer(minLength: 8)

            Button {
                controller.trigger(
                    reduceMotion: envReduceMotion || forceReduceMotion,
                    announcement: "Joined Design review call. 4 participants on the call."
                )
            } label: {
                Text("Join")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(DitherWaveTheme.ctaPrimaryText)
                    .frame(width: 86, height: 46)
                    .background(Capsule().fill(DitherWaveTheme.ctaPrimaryFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Join call")
            .accessibilityHint("Joins the Design review call with Mia, Leo, and Ana")
            .padding(.trailing, 14)
        }
    }

    private var stateB: some View {
        HStack(spacing: 14) {
            HStack(spacing: -11) {
                StylizedAvatarView(index: 0)
                StylizedAvatarView(index: 1)
                StylizedAvatarView(index: 2)
                StylizedAvatarView(index: 3)
            }
            .padding(.leading, 18)

            VStack(alignment: .leading, spacing: 2) {
                Text("You're in")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(DitherWaveTheme.textPrimary)
                Text("4 on the call · 00:12")
                    .font(.system(size: 13, weight: .regular))
                    .foregroundStyle(DitherWaveTheme.textMuted)
            }

            Spacer(minLength: 8)

            Button {
                controller.trigger(
                    reduceMotion: envReduceMotion || forceReduceMotion,
                    announcement: "Left Design review call."
                )
            } label: {
                Text("Leave")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(DitherWaveTheme.textPrimary)
                    .frame(width: 86, height: 46)
                    .background(Capsule().fill(DitherWaveTheme.ctaSecondaryFill))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Leave call")
            .accessibilityHint("Leaves the Design review call and resets preview")
            .padding(.trailing, 14)
        }
    }
}

// MARK: - Complete 3-Card Showcase View

/// Full 3-card dark-mode showcase matching the exact composition of `@_crisjav`'s showcase
/// (`BoardingPassCard` on left + `DeployCard` & `JoinCallCard` stacked on right).
public struct DitherWaveShowcaseView: View {
    @Environment(\.accessibilityReduceMotion) private var envReduceMotion

    @State private var card0: DitherWaveController
    @State private var card1: DitherWaveController
    @State private var card2: DitherWaveController
    @State private var useMetal: Bool

    public let showControls: Bool
    public let forceReduceMotion: Bool
    public let shaderLibrary: ShaderLibrary

    public init(
        card0: DitherWaveController = DitherWaveController(),
        card1: DitherWaveController = DitherWaveController(),
        card2: DitherWaveController = DitherWaveController(),
        useMetal: Bool = true,
        showControls: Bool = true,
        forceReduceMotion: Bool = false,
        shaderLibrary: ShaderLibrary = .default
    ) {
        self._card0 = State(initialValue: card0)
        self._card1 = State(initialValue: card1)
        self._card2 = State(initialValue: card2)
        self._useMetal = State(initialValue: useMetal)
        self.showControls = showControls
        self.forceReduceMotion = forceReduceMotion
        self.shaderLibrary = shaderLibrary
    }

    public var body: some View {
        VStack(spacing: 24) {
            HStack(alignment: .top, spacing: 20) {
                BoardingPassCard(
                    controller: card0,
                    palette: .prism,
                    useMetal: useMetal,
                    forceReduceMotion: forceReduceMotion,
                    shaderLibrary: shaderLibrary
                )

                VStack(spacing: 20) {
                    DeployCard(
                        controller: card1,
                        palette: .sunset,
                        useMetal: useMetal,
                        forceReduceMotion: forceReduceMotion,
                        shaderLibrary: shaderLibrary
                    )
                    JoinCallCard(
                        controller: card2,
                        palette: .lagoon,
                        useMetal: useMetal,
                        forceReduceMotion: forceReduceMotion,
                        shaderLibrary: shaderLibrary
                    )
                }
            }

            if showControls {
                HStack(spacing: 12) {
                    Button("Replay Staggered Choreography") {
                        replayStaggeredChoreography()
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(DitherWaveTheme.ctaSecondaryFill)

                    Button("Reset All") {
                        card0.reset()
                        card1.reset()
                        card2.reset()
                    }
                    .buttonStyle(.bordered)

                    Toggle("Metal Shader", isOn: $useMetal)
                        .toggleStyle(.switch)
                        .fixedSize()
                        .foregroundStyle(DitherWaveTheme.textMuted)
                }
                .font(.system(size: 13, weight: .medium))
            }
        }
        .padding(.horizontal, 65)
        .padding(.vertical, 70)
        .background(DitherWaveTheme.backdrop)
    }

    private func replayStaggeredChoreography() {
        let now = Date().timeIntervalSinceReferenceDate
        let reduce = envReduceMotion || forceReduceMotion
        card0.trigger(atReferenceTimestamp: now, offset: DitherWaveController.staggerOffsets[0], reduceMotion: reduce)
        card1.trigger(atReferenceTimestamp: now, offset: DitherWaveController.staggerOffsets[1], reduceMotion: reduce)
        card2.trigger(atReferenceTimestamp: now, offset: DitherWaveController.staggerOffsets[2], reduceMotion: reduce)
    }
}
