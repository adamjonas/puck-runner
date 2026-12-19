import Foundation

/// Camera-independent detector. Coordinates stay in the source image until publication.
/// Full-frame connected components keep separate objects separate, even at grid boundaries.
struct BallTrackingCore {
    enum Mode { case brightBall, darkPuck }
    struct Detection {
        let position: CGPoint
        let confidence: Double
        let radius: Double
        let diameterPixels: Double
        let stretched: Bool
    }
    private struct Candidate {
        let position: CGPoint
        let area: Double
        let quality: Double
        let diameterPixels: Double
        let stretched: Bool
    }

    var mode: Mode = .brightBall
    var surface: PlayingSurface? {
        didSet { surfaceSpans = [] }
    }
    private var surfaceSpans: [Range<Int>] = []
    private var spanWidth = 0
    private var spanHeight = 0
    private(set) var sceneBrightness = 1.0
    var targetHue: Double?
    var seed: CGPoint?
    private var last: Candidate?
    private var lastTime: Double = 0
    private var velocity = CGPoint(x: 0, y: 0)
    private var pending: Candidate?
    private var pendingTime: Double = 0

    mutating func reset() {
        last = nil
        pending = nil
        velocity = CGPoint(x: 0, y: 0)
        lastTime = 0
    }

    /// Select the actual ball's color, including orange/pink training balls.
    /// Ignore pale highlights and average hue on a circle to handle red across 0 degrees.
    mutating func select(at point: CGPoint, pixels: UnsafePointer<UInt8>,
                         width: Int, height: Int, bytesPerRow: Int) {
        guard width > 0, height > 0, bytesPerRow >= width * 4,
              (0...1).contains(point.x), (0...1).contains(point.y) else { return }
        reset()
        seed = point
        targetHue = nil
        guard mode == .brightBall else { return }
        let cx = Int(point.x * Double(width - 1)), cy = Int(point.y * Double(height - 1))
        var hues: [Double] = []
        for y in max(0, cy - 3)...min(height - 1, cy + 3) {
            for x in max(0, cx - 3)...min(width - 1, cx + 3) {
                let i = y * bytesPerRow + x * 4
                let hsv = Self.hsv(pixels[i + 2], pixels[i + 1], pixels[i])
                if hsv.s > 0.25 && hsv.v > 0.15 { hues.append(hsv.h) }
            }
        }
        // Circular mean handles red hues straddling 0/360 degrees.
        if hues.count >= 5 {
            let sinSum = hues.reduce(0) { $0 + sin($1 * .pi / 180) }
            let cosSum = hues.reduce(0) { $0 + cos($1 * .pi / 180) }
            targetHue = (atan2(sinSum, cosSum) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
        }
    }

    mutating func detect(pixels: UnsafePointer<UInt8>, width: Int, height: Int,
                         bytesPerRow: Int, timestamp: Double) -> Detection? {
        guard width > 0, height > 0, bytesPerRow >= width * 4, timestamp.isFinite else { return nil }
        if last != nil && (timestamp - lastTime > 0.3 || timestamp <= lastTime) { reset() }
        // At 720p this is ~58k samples. Scaling caps cost for higher-resolution cameras.
        let step = max(2, max(width, height) / 320)
        let cols = (width + step - 1) / step, rows = (height + step - 1) / step
        let count = cols * rows
        // The mask stays fixed until the phone or outline changes. A convex
        // quadrilateral intersects each sensor row in one contiguous span.
        if let surface, surfaceSpans.isEmpty || width != spanWidth || height != spanHeight {
            spanWidth = width
            spanHeight = height
            surfaceSpans = (0..<rows).map { row in
                let x = Double(row * step) / Double(height)
                var start: Int?
                for col in 0..<cols {
                    let p = CGPoint(x: x, y: 1 - Double(col * step) / Double(width))
                    if surface.contains(p) {
                        if start == nil { start = col }
                    } else if let start { return start..<col }
                }
                return (start ?? cols)..<cols
            }
        }
        var mask = [UInt8](repeating: 0, count: count)
        var light = [UInt8](repeating: 0, count: count)
        var brightnessSum = 0.0, brightnessSamples = 0.0
        for gy in 0..<rows {
            let span = surfaceSpans.isEmpty ? 0..<cols : surfaceSpans[gy]
            // Dark pucks need surrounding brightness just beyond the outline.
            for gx in (mode == .darkPuck ? 0..<cols : span) {
                let i = gy * step * bytesPerRow + gx * step * 4
                let b = pixels[i], g = pixels[i + 1], r = pixels[i + 2]
                let index = gy * cols + gx
                light[index] = max(r, g, b)
                if mode == .darkPuck && !span.contains(gx) { continue }
                brightnessSum += Double(light[index])
                brightnessSamples += 1
                if mode == .darkPuck {
                    mask[index] = light[index] <= 85 ? 1 : 0
                } else {
                    let hsv = Self.hsv(r, g, b)
                    let hueMatch: Bool
                    if let hue = targetHue {
                        let delta = abs(hsv.h - hue)
                        hueMatch = min(delta, 360 - delta) <= 24
                    } else {
                        hueMatch = hsv.h >= 32 && hsv.h <= 100
                    }
                    mask[index] = hueMatch && hsv.s >= 0.28 && hsv.v >= 0.16 ? 1 : 0
                }
            }
        }

        sceneBrightness = brightnessSum / (255 * max(1, brightnessSamples))
        var candidates: [Candidate] = []
        var queue: [Int] = []
        queue.reserveCapacity(1024)
        for index in 0..<count where mask[index] == 1 {
            queue.removeAll(keepingCapacity: true)
            queue.append(index)
            mask[index] = 2
            var head = 0, sumX = 0, sumY = 0, brightness = 0
            var minX = cols, minY = rows, maxX = 0, maxY = 0
            while head < queue.count {
                let cell = queue[head]; head += 1
                let x = cell % cols, y = cell / cols
                sumX += x; sumY += y; brightness += Int(light[cell])
                minX = min(minX, x); maxX = max(maxX, x)
                minY = min(minY, y); maxY = max(maxY, y)
                for ny in max(0, y - 1)...min(rows - 1, y + 1) {
                    for nx in max(0, x - 1)...min(cols - 1, x + 1) {
                        let neighbor = ny * cols + nx
                        if mask[neighbor] == 1 {
                            mask[neighbor] = 2
                            queue.append(neighbor)
                        }
                    }
                }
            }
            let area = Double(queue.count)
            let w = Double(maxX - minX + 1), h = Double(maxY - minY + 1)
            let fill = area / (w * h), aspect = max(w, h) / min(w, h)
            // Scale-relative limits allow small distant balls and close-up pucks.
            guard area >= 6, area / Double(count) <= 0.045,
                  min(w, h) >= 2, aspect <= (mode == .darkPuck ? 2.8 : 3.2), fill >= 0.38 else { continue }
            var contrastQuality = 1.0
            if mode == .darkPuck {
                var surroundSum = 0, surroundCount = 0
                let margin = max(2, Int(max(w, h) * 0.4))
                for y in max(0, minY - margin)...min(rows - 1, maxY + margin) {
                    for x in max(0, minX - margin)...min(cols - 1, maxX + margin) {
                        if x < minX || x > maxX || y < minY || y > maxY {
                            surroundSum += Int(light[y * cols + x]); surroundCount += 1
                        }
                    }
                }
                let contrast = Double(surroundSum) / Double(max(1, surroundCount)) - Double(brightness) / area
                guard contrast >= 28 else { continue }
                contrastQuality = min(1, contrast / 80)
            }
            let position = CGPoint(x: Double(sumX) / area * Double(step) / Double(width),
                                   y: Double(sumY) / area * Double(step) / Double(height))
            let quality = 0.35 * min(1, fill / 0.75) + 0.25 / sqrt(aspect)
                + 0.2 * min(1, area / 20) + 0.2 * contrastQuality
            candidates.append(Candidate(position: position, area: area / Double(count), quality: quality,
                                        diameterPixels: min(w, h) * Double(step), stretched: mode == .brightBall && aspect > 2.2))
        }

        let dt = min(0.1, max(1.0 / 120, timestamp - lastTime))
        let predicted = last.map { CGPoint(x: $0.position.x + velocity.x * dt,
                                           y: $0.position.y + velocity.y * dt) }
        let ranked = candidates.compactMap { candidate -> (Candidate, Double)? in
            var score = candidate.quality
            if let last = last, let predicted = predicted {
                let distance = Self.distance(candidate.position, predicted)
                let gate = min(0.4, 0.10 + 2.5 * dt)
                let ratio = candidate.area / last.area
                guard distance < gate, ratio > 0.22, ratio < 4.5 else { return nil }
                score = 0.5 * score + 0.35 * (1 - distance / gate) + 0.15 * min(ratio, 1 / ratio)
            } else if let seed = seed {
                let distance = Self.distance(candidate.position, seed)
                guard distance < 0.16 else { return nil }
                score = 0.5 * score + 0.5 * (1 - distance / 0.16)
            }
            return (candidate, score)
        }.sorted { $0.1 > $1.1 }
        guard let (best, score) = ranked.first else { pending = nil; return nil }
        // Do not arbitrarily select between equally plausible objects on acquisition.
        if last == nil && seed == nil && ranked.count > 1 && score - ranked[1].1 < 0.06 {
            pending = nil
            return nil
        }
        if last == nil {
            guard let prior = pending, timestamp > pendingTime, timestamp - pendingTime < 0.15,
                  Self.distance(prior.position, best.position) < 0.10 else {
                pending = best; pendingTime = timestamp
                return nil
            }
        }
        if let last = last {
            // Bounded prediction guides association only; never publish invented observations.
            velocity.x = 0.5 * velocity.x + 0.5 * max(-3, min(3, (best.position.x - last.position.x) / dt))
            velocity.y = 0.5 * velocity.y + 0.5 * max(-3, min(3, (best.position.y - last.position.y) / dt))
        }
        last = best; lastTime = timestamp; pending = nil; seed = nil
        return Detection(position: best.position, confidence: min(1, max(0, score)),
                         radius: sqrt(best.area / .pi), diameterPixels: best.diameterPixels, stretched: best.stretched)
    }

    private static func distance(_ a: CGPoint, _ b: CGPoint) -> Double { hypot(a.x - b.x, a.y - b.y) }
    private static func hsv(_ r: UInt8, _ g: UInt8, _ b: UInt8) -> (h: Double, s: Double, v: Double) {
        let r = Double(r), g = Double(g), b = Double(b)
        let hi = max(r, g, b), delta = hi - min(r, g, b)
        guard delta > 0 else { return (0, 0, hi / 255) }
        let sector = hi == r ? (g - b) / delta : (hi == g ? (b - r) / delta + 2 : (r - g) / delta + 4)
        return ((sector * 60 + 360).truncatingRemainder(dividingBy: 360), delta / hi, hi / 255)
    }
}

/// Normalized coordinates need a substantial speed coefficient to avoid stickhandling lag.
struct OneEuroFilterState {
    private var raw: Double
    private var filtered: Double
    private var derivative = 0.0
    private var time: Double
    init(value: Double, timestamp: Double) { raw = value; filtered = value; time = timestamp }
    mutating func filter(value: Double, timestamp: Double,
                         minCutoff: Double = 3, beta: Double = 12, dCutoff: Double = 1) -> Double {
        let dt = timestamp - time
        guard dt > 0, dt < 0.3 else {
            self = OneEuroFilterState(value: value, timestamp: timestamp)
            return value
        }
        func alpha(_ cutoff: Double) -> Double { 1 / (1 + 1 / (2 * .pi * cutoff * dt)) }
        derivative += alpha(dCutoff) * ((value - raw) / dt - derivative)
        // On the first frame of a cut the derivative can still point the
        // other way. Respond to real displacement above the jitter floor.
        let speed = max(abs(derivative), max(0, abs(value - raw) - 0.004) / dt)
        filtered += alpha(minCutoff + beta * speed) * (value - filtered)
        raw = value; time = timestamp
        return filtered
    }
}
