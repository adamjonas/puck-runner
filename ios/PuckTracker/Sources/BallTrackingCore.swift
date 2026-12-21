import Foundation

/// One camera image in either layout the capture session delivers: packed BGRA,
/// or the camera's own bi-planar YCbCr (a luma plane plus a half-size CbCr plane).
/// The bi-planar layout is what the sensor pipeline produces, so asking for it
/// saves the phone a full-frame colour conversion on every frame.
struct PixelFrame {
    enum Matrix { case bt601, bt709 }

    let width: Int
    let height: Int
    private let base: UnsafePointer<UInt8>       // BGRA bytes, or the luma plane
    private let bytesPerRow: Int
    private let chroma: UnsafePointer<UInt8>?     // interleaved Cb, Cr; nil for BGRA
    private let chromaBytesPerRow: Int
    // YCbCr to RGB in 16.16 fixed point.
    private let lumaOffset: Int
    private let lumaGain: Int
    private let crToR: Int
    private let cbToG: Int
    private let crToG: Int
    private let cbToB: Int

    init?(bgra: UnsafePointer<UInt8>, width: Int, height: Int, bytesPerRow: Int) {
        guard width > 0, height > 0, bytesPerRow >= width * 4 else { return nil }
        self.width = width
        self.height = height
        base = bgra
        self.bytesPerRow = bytesPerRow
        chroma = nil
        chromaBytesPerRow = 0
        (lumaOffset, lumaGain, crToR, cbToG, crToG, cbToB) = (0, 0, 0, 0, 0, 0)
    }

    init?(luma: UnsafePointer<UInt8>, lumaBytesPerRow: Int, chroma: UnsafePointer<UInt8>, chromaBytesPerRow: Int,
          width: Int, height: Int, matrix: Matrix, videoRange: Bool) {
        guard width > 0, height > 0, lumaBytesPerRow >= width, chromaBytesPerRow >= (width + 1) / 2 * 2 else { return nil }
        self.width = width
        self.height = height
        base = luma
        bytesPerRow = lumaBytesPerRow
        self.chroma = chroma
        self.chromaBytesPerRow = chromaBytesPerRow
        // Video range keeps luma in 16...235 and chroma in 16...240.
        let lumaScale = videoRange ? 255.0 / 219 : 1, chromaScale = videoRange ? 255.0 / 224 : 1
        let (r, gb, gr, b): (Double, Double, Double, Double) = matrix == .bt601
            ? (1.402, 0.344136, 0.714136, 1.772) : (1.5748, 0.187324, 0.468124, 1.8556)
        func fixed(_ value: Double) -> Int { Int((value * 65536).rounded()) }
        lumaOffset = videoRange ? 16 : 0
        lumaGain = fixed(lumaScale)
        crToR = fixed(r * chromaScale)
        cbToG = fixed(gb * chromaScale)
        crToG = fixed(gr * chromaScale)
        cbToB = fixed(b * chromaScale)
    }

    @inline(__always) private static func byte(_ fixed: Int) -> Int {
        min(255, max(0, (fixed + 32768) >> 16))
    }

    @inline(__always) func rgb(_ x: Int, _ y: Int) -> (r: Int, g: Int, b: Int) {
        guard let chroma else {
            let pixel = base + y * bytesPerRow + x * 4
            return (Int(pixel[2]), Int(pixel[1]), Int(pixel[0]))
        }
        let luma = (Int(base[y * bytesPerRow + x]) - lumaOffset) * lumaGain
        let pair = chroma + (y >> 1) * chromaBytesPerRow + (x >> 1) * 2
        let cb = Int(pair[0]) - 128, cr = Int(pair[1]) - 128
        return (Self.byte(luma + crToR * cr), Self.byte(luma - cbToG * cb - crToG * cr), Self.byte(luma + cbToB * cb))
    }

    /// How light a pixel is, 0-255: its brightest channel, in either layout. Luma
    /// alone would call a dark blue line as dark as a black puck.
    @inline(__always) func light(_ x: Int, _ y: Int) -> Int {
        let (r, g, b) = rgb(x, y)
        return max(r, g, b)
    }
}

/// Camera-independent detector. Coordinates stay in the source image until publication.
/// Connected components keep separate objects separate, even at grid boundaries.
///
/// Finding the ball reads the whole playing area on a coarse grid. Once it is
/// found, each frame reads only the window the ball can have reached, with looser
/// rules for motion blur and for a stick blade across the ball, and then
/// re-measures the winner on every pixel.
struct BallTrackingCore {
    enum Mode { case brightBall, darkPuck }
    struct Detection {
        let position: CGPoint
        let confidence: Double
        let radius: Double
        let diameterPixels: Double
        let stretched: Bool
    }

    /// What a pixel must look like, and what shape a group of them may have.
    private struct Rules {
        let saturation: Int     // percent of the brightest channel
        let value: Int          // brightest channel, 0-255
        let dark: Int           // dark puck: the lightest a puck pixel may be
        let contrast: Double    // dark puck: how much lighter the surround must be
        let cells: Int          // smallest group of grid cells
        let aspect: Double      // longest side over shortest
        let puckAspect: Double
        let fill: Double        // share of its bounding box a group must cover
    }
    private static let finding = Rules(saturation: 28, value: 41, dark: 85, contrast: 28,
                                       cells: 6, aspect: 3.2, puckAspect: 2.8, fill: 0.38)
    /// A fast cut smears the ball into a paler streak, and a stick can cover part
    /// of it. Only the search window around a ball already being followed uses these.
    private static let following = Rules(saturation: 22, value: 34, dark: 85, contrast: 22,
                                         cells: 4, aspect: 4.5, puckAspect: 3.6, fill: 0.30)

    /// One connected group of matching grid cells.
    private struct Blob {
        var cells = 0, sumX = 0, sumY = 0, light = 0
        var minX: Int, minY: Int, maxX: Int, maxY: Int
        var width: Int { maxX - minX + 1 }
        var height: Int { maxY - minY + 1 }

        mutating func absorb(_ other: Blob) {
            cells += other.cells; sumX += other.sumX; sumY += other.sumY; light += other.light
            minX = min(minX, other.minX); maxX = max(maxX, other.maxX)
            minY = min(minY, other.minY); maxY = max(maxY, other.maxY)
        }
    }
    private struct Candidate {
        var position: CGPoint
        let area: Double
        let quality: Double
        let diameterPixels: Double
        let stretched: Bool
        let blob: Blob
        var extent: Int { max(blob.width, blob.height) }
    }
    /// A half-open rectangle of grid cells.
    private struct Window {
        let x0: Int, y0: Int, x1: Int, y1: Int
        var count: Int { (x1 - x0) * (y1 - y0) }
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
    /// The ball's estimated speed, in image widths and heights a second. It only steers the search.
    private(set) var velocity = CGPoint(x: 0, y: 0)
    private var pending: Candidate?
    private var pendingTime: Double = 0
    /// Where the ball was when it disappeared, for a quick return from behind an obstacle.
    private var lost: Candidate?
    private var lostTime: Double = 0

    // The sampling grid, and scratch space that is reused from frame to frame.
    private var step = 0
    private var cols = 0
    private var rows = 0
    private var mask: [UInt8] = []
    private var light: [UInt8] = []
    private var queue: [Int] = []
    /// Grid cells read by the last `detect`, against `gridCells` in the whole image.
    private(set) var cellsScanned = 0
    var gridCells: Int { cols * rows }

    mutating func reset() {
        forget()
        lost = nil
    }

    private mutating func forget() {
        last = nil
        pending = nil
        velocity = CGPoint(x: 0, y: 0)
        lastTime = 0
    }

    // MARK: - Selecting a colour

    /// Select the actual ball's color, including orange/pink training balls.
    mutating func select(at point: CGPoint, in frame: PixelFrame) {
        guard (0...1).contains(point.x), (0...1).contains(point.y) else { return }
        reset()
        seed = point
        targetHue = nil
        guard mode == .brightBall else { return }
        let cx = Int(point.x * Double(frame.width - 1)), cy = Int(point.y * Double(frame.height - 1))
        var hues: [Double] = []
        for y in max(0, cy - 5)...min(frame.height - 1, cy + 5) {
            for x in max(0, cx - 5)...min(frame.width - 1, cx + 5) {
                let (r, g, b) = frame.rgb(x, y)
                let hi = max(r, g, b), delta = hi - min(r, g, b)
                // Ignore pale highlights and shadows: saturation above 0.25, value above 0.15.
                if delta * 100 > 25 * hi && hi * 100 > 15 * 255 { hues.append(Self.hue(r, g, b, hi, delta)) }
            }
        }
        if hues.count >= 5 { targetHue = Self.typicalHue(hues) }
    }

    /// The hue most of the patch agrees on. A tap near the ball's edge also covers
    /// floor, and a highlight tints a few pixels; neither may colour the result.
    private static func typicalHue(_ hues: [Double]) -> Double {
        func apart(_ a: Double, _ b: Double) -> Double {
            let delta = abs(a - b)
            return min(delta, 360 - delta)
        }
        // The sample nearest to all the others sits in the middle of the largest group.
        var middle = hues[0], least = Double.infinity
        for hue in hues {
            let total = hues.reduce(0) { $0 + apart(hue, $1) }
            if total < least { least = total; middle = hue }
        }
        // Average that group on a circle, so red hues either side of 0 degrees agree.
        var sinSum = 0.0, cosSum = 0.0
        for hue in hues where apart(hue, middle) <= 15 {
            sinSum += sin(hue * .pi / 180)
            cosSum += cos(hue * .pi / 180)
        }
        return (atan2(sinSum, cosSum) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
    }

    // MARK: - Detecting

    mutating func detect(_ frame: PixelFrame, timestamp: Double) -> Detection? {
        guard timestamp.isFinite else { return nil }
        if let last, timestamp - lastTime > 0.3 || timestamp <= lastTime {
            if timestamp > lastTime { lost = last; lostTime = lastTime } else { lost = nil }
            forget()
        }
        layout(frame)
        measureBrightness(frame)
        cellsScanned = 0

        let dt = min(0.1, max(1.0 / 120, timestamp - lastTime))
        let gate = min(0.4, 0.10 + 2.5 * dt)
        // Behind a blade the ball can reverse. Expand the search with elapsed
        // time, but never carry its centre more than one 60 Hz step ahead.
        let lead = min(dt, 1.0 / 60)
        let predicted = last.map { CGPoint(x: $0.position.x + velocity.x * lead, y: $0.position.y + velocity.y * lead) }
        let everything = Window(x0: 0, y0: 0, x1: cols, y1: rows)
        let rules: Rules
        let candidates: [Candidate]
        if let last, let predicted {
            // Follow: read only the window the ball can have reached. Nothing
            // outside it could be accepted, so a miss here needs no wider search.
            rules = Self.following
            let window = searchWindow(around: predicted, gate: gate, pad: last.extent + 2, frame)
            var blobs = window.count * 2 < gridCells ? groups(frame, window, rules) : []
            // An object cut off by the window could pass for a ball. Judge it whole instead.
            if window.count * 2 >= gridCells || blobs.contains(where: { isCutOff($0, by: window) }) {
                blobs = groups(frame, everything, rules).filter {
                    $0.maxX >= window.x0 && $0.minX < window.x1 && $0.maxY >= window.y0 && $0.minY < window.y1
                }
            }
            // Each piece on its own, and the pieces put back together. The ranking chooses:
            // a ball behind a blade is best explained whole, a ball beside a speck alone.
            let limit = Int(Double(last.extent) * 1.35) + 1
            candidates = (blobs + joined(blobs, limit: limit)).compactMap { candidate($0, frame, rules) }
        } else {
            // Find: every cell of the playing area, strict rules.
            rules = Self.finding
            candidates = groups(frame, everything, rules).compactMap { candidate($0, frame, rules) }
        }
        let ranked = rank(candidates, predicted: predicted, gate: gate)

        guard let (winner, score) = ranked.first else { pending = nil; return nil }
        var best = winner
        // Do not arbitrarily select between equally plausible objects on acquisition.
        if last == nil && seed == nil && ranked.count > 1 && score - ranked[1].1 < 0.06 {
            pending = nil
            return nil
        }
        if last == nil {
            // A ball back where it vanished a moment ago, and the same size, needs no second look.
            let returned = lost.map {
                timestamp - lostTime < 1 && Self.distance($0.position, best.position) < 0.06
                    && (0.6...1.6).contains(best.area / $0.area)
            } ?? false
            if !returned {
                guard let prior = pending, timestamp > pendingTime, timestamp - pendingTime < 0.15,
                      Self.distance(prior.position, best.position) < 0.10 else {
                    pending = best; pendingTime = timestamp
                    return nil
                }
            }
        }
        best.position = refined(best, frame, rules)
        if let last = last {
            // Bounded prediction guides association only; never publish invented observations.
            velocity.x = Self.blend(velocity.x, max(-3, min(3, (best.position.x - last.position.x) / dt)))
            velocity.y = Self.blend(velocity.y, max(-3, min(3, (best.position.y - last.position.y) / dt)))
        }
        last = best; lastTime = timestamp; pending = nil; seed = nil; lost = nil
        return Detection(position: best.position, confidence: min(1, max(0, score)),
                         radius: sqrt(best.area / .pi), diameterPixels: best.diameterPixels, stretched: best.stretched)
    }

    /// On a turn the old speed points the wrong way. Drop it rather than average
    /// it in, or the next prediction overshoots away from the ball.
    private static func blend(_ old: Double, _ measured: Double) -> Double {
        old * measured < 0 ? 0.5 * measured : 0.5 * old + 0.5 * measured
    }

    private func rank(_ candidates: [Candidate], predicted: CGPoint?, gate: Double) -> [(Candidate, Double)] {
        candidates.compactMap { candidate -> (Candidate, Double)? in
            var score = candidate.quality
            if let last, let predicted {
                let distance = Self.distance(candidate.position, predicted)
                let ratio = candidate.area / last.area
                guard distance < gate, ratio > 0.22, ratio < 4.5 else { return nil }
                score = 0.5 * score + 0.35 * (1 - distance / gate) + 0.15 * min(ratio, 1 / ratio)
            } else if let seed {
                let distance = Self.distance(candidate.position, seed)
                guard distance < 0.16 else { return nil }
                score = 0.5 * score + 0.5 * (1 - distance / 0.16)
            }
            return (candidate, score)
        }.sorted { $0.1 > $1.1 }
    }

    // MARK: - Grid

    private mutating func layout(_ frame: PixelFrame) {
        // At 720p this is ~58k cells. Scaling caps cost for higher-resolution cameras.
        let step = max(2, max(frame.width, frame.height) / 320)
        let cols = (frame.width + step - 1) / step, rows = (frame.height + step - 1) / step
        if cols * rows != mask.count {
            mask = [UInt8](repeating: 0, count: cols * rows)
            light = [UInt8](repeating: 0, count: cols * rows)
            queue.reserveCapacity(1024)
        }
        (self.step, self.cols, self.rows) = (step, cols, rows)
        // The mask stays fixed until the phone or outline changes. A convex
        // quadrilateral intersects each sensor row in one contiguous span.
        if let surface, surfaceSpans.isEmpty || frame.width != spanWidth || frame.height != spanHeight {
            surfaceSpans = (0..<rows).map { row in
                let x = Double(row * step) / Double(frame.height)
                var start: Int?
                for col in 0..<cols {
                    let p = CGPoint(x: x, y: 1 - Double(col * step) / Double(frame.width))
                    if surface.contains(p) {
                        if start == nil { start = col }
                    } else if let start { return start..<col }
                }
                return (start ?? cols)..<cols
            }
        }
        spanWidth = frame.width
        spanHeight = frame.height
    }

    private func span(_ row: Int) -> Range<Int> {
        surfaceSpans.isEmpty ? 0..<cols : surfaceSpans[row]
    }

    /// Setup advice needs the light level of the whole playing area, whatever
    /// window the detector reads. Every fourth cell each way is plenty for a mean.
    private mutating func measureBrightness(_ frame: PixelFrame) {
        var sum = 0, samples = 0
        for gy in stride(from: 0, to: rows, by: 4) {
            let span = span(gy)
            for gx in stride(from: span.lowerBound, to: span.upperBound, by: 4) {
                sum += frame.light(gx * step, gy * step)
                samples += 1
            }
        }
        sceneBrightness = samples > 0 ? Double(sum) / (255 * Double(samples)) : 1
    }

    private func searchWindow(around point: CGPoint, gate: Double, pad: Int, _ frame: PixelFrame) -> Window {
        let cx = Int(point.x * Double(frame.width)) / step, cy = Int(point.y * Double(frame.height)) / step
        let reachX = Int((gate * Double(frame.width) / Double(step)).rounded(.up)) + pad
        let reachY = Int((gate * Double(frame.height) / Double(step)).rounded(.up)) + pad
        let x0 = min(cols, max(0, cx - reachX)), y0 = min(rows, max(0, cy - reachY))
        return Window(x0: x0, y0: y0, x1: max(x0, min(cols, cx + reachX + 1)), y1: max(y0, min(rows, cy + reachY + 1)))
    }

    private func isCutOff(_ blob: Blob, by window: Window) -> Bool {
        (blob.minX == window.x0 && window.x0 > 0) || (blob.maxX == window.x1 - 1 && window.x1 < cols)
            || (blob.minY == window.y0 && window.y0 > 0) || (blob.maxY == window.y1 - 1 && window.y1 < rows)
    }

    // MARK: - Pixels

    @inline(__always) private static func hue(_ r: Int, _ g: Int, _ b: Int, _ hi: Int, _ delta: Int) -> Double {
        let sector = hi == r ? Double(g - b) / Double(delta)
            : (hi == g ? Double(b - r) / Double(delta) + 2 : Double(r - g) / Double(delta) + 4)
        return sector < 0 ? sector * 60 + 360 : sector * 60
    }

    @inline(__always) private func isBallColour(_ frame: PixelFrame, _ x: Int, _ y: Int, _ rules: Rules) -> Bool {
        let (r, g, b) = frame.rgb(x, y)
        let hi = max(r, g, b), delta = hi - min(r, g, b)
        // Whole-number tests turn away nearly every background pixel before any hue arithmetic.
        guard hi >= rules.value, delta * 100 >= rules.saturation * hi else { return false }
        let hue = Self.hue(r, g, b, hi, delta)
        if let target = targetHue {
            let apart = abs(hue - target)
            return min(apart, 360 - apart) <= 24
        }
        return hue >= 32 && hue <= 100
    }

    @inline(__always) private func matches(_ frame: PixelFrame, _ x: Int, _ y: Int, _ rules: Rules) -> Bool {
        mode == .darkPuck ? frame.light(x, y) <= rules.dark : isBallColour(frame, x, y, rules)
    }

    /// Mark the matching cells of `window` and collect each connected group.
    private mutating func groups(_ frame: PixelFrame, _ window: Window, _ rules: Rules) -> [Blob] {
        // Take the scratch buffers out of `self` for the loops and put them back after.
        var mask = self.mask, light = self.light, queue = self.queue
        (self.mask, self.light, self.queue) = ([], [], [])
        defer { (self.mask, self.light, self.queue) = (mask, light, queue) }
        cellsScanned += window.count
        let cols = self.cols, step = self.step, dark = mode == .darkPuck

        for gy in window.y0..<window.y1 {
            let span = span(gy), row = gy * cols, y = gy * step
            for gx in window.x0..<window.x1 {
                var hit: UInt8 = 0
                if span.contains(gx) {
                    if dark {
                        let level = frame.light(gx * step, y)
                        light[row + gx] = UInt8(level)
                        hit = level <= rules.dark ? 1 : 0
                    } else if isBallColour(frame, gx * step, y, rules) {
                        hit = 1
                    }
                }
                mask[row + gx] = hit
            }
        }

        var blobs: [Blob] = []
        for gy in window.y0..<window.y1 {
            for gx in window.x0..<window.x1 where mask[gy * cols + gx] == 1 {
                queue.removeAll(keepingCapacity: true)
                queue.append(gy * cols + gx)
                mask[gy * cols + gx] = 2
                var blob = Blob(minX: gx, minY: gy, maxX: gx, maxY: gy)
                var head = 0
                while head < queue.count {
                    let cell = queue[head]; head += 1
                    let x = cell % cols, y = cell / cols
                    blob.cells += 1; blob.sumX += x; blob.sumY += y
                    if dark { blob.light += Int(light[cell]) }
                    blob.minX = min(blob.minX, x); blob.maxX = max(blob.maxX, x)
                    blob.minY = min(blob.minY, y); blob.maxY = max(blob.maxY, y)
                    for ny in max(window.y0, y - 1)...min(window.y1 - 1, y + 1) {
                        for nx in max(window.x0, x - 1)...min(window.x1 - 1, x + 1) {
                            let neighbor = ny * cols + nx
                            if mask[neighbor] == 1 {
                                mask[neighbor] = 2
                                queue.append(neighbor)
                            }
                        }
                    }
                }
                blobs.append(blob)
            }
        }
        return blobs
    }

    /// A stick blade across the ball leaves two or three pieces. Put back together
    /// pieces that, combined, are no bigger than the ball was a frame ago, and
    /// return those combinations. Two balls side by side are wider than that and stay apart.
    private func joined(_ blobs: [Blob], limit: Int) -> [Blob] {
        var pieces = blobs.filter { $0.cells >= 2 }.sorted { $0.cells > $1.cells }
        var combined = [Bool](repeating: false, count: pieces.count)
        var i = 0
        while i < pieces.count {
            var grew = false
            var j = i + 1
            while j < pieces.count {
                let width = max(pieces[i].maxX, pieces[j].maxX) - min(pieces[i].minX, pieces[j].minX) + 1
                let height = max(pieces[i].maxY, pieces[j].maxY) - min(pieces[i].minY, pieces[j].minY) + 1
                if width <= limit && height <= limit {
                    pieces[i].absorb(pieces.remove(at: j))
                    combined.remove(at: j)
                    combined[i] = true
                    grew = true
                } else {
                    j += 1
                }
            }
            // A bigger box may now reach a piece it could not before.
            if !grew { i += 1 }
        }
        return zip(pieces, combined).filter { $0.1 }.map { $0.0 }
    }

    private func candidate(_ blob: Blob, _ frame: PixelFrame, _ rules: Rules) -> Candidate? {
        let area = Double(blob.cells)
        let w = Double(blob.width), h = Double(blob.height)
        let fill = area / (w * h), aspect = max(w, h) / min(w, h)
        // Scale-relative limits allow small distant balls and close-up pucks.
        guard blob.cells >= rules.cells, area / Double(gridCells) <= 0.045, min(w, h) >= 2,
              aspect <= (mode == .darkPuck ? rules.puckAspect : rules.aspect), fill >= rules.fill else { return nil }
        var contrastQuality = 1.0
        if mode == .darkPuck {
            // A puck is darker than the floor around it. The ring can reach past the
            // playing area, so read it from the image rather than from the grid.
            var surroundSum = 0, surroundCount = 0
            let margin = max(2, Int(max(w, h) * 0.4))
            for y in max(0, blob.minY - margin)...min(rows - 1, blob.maxY + margin) {
                for x in max(0, blob.minX - margin)...min(cols - 1, blob.maxX + margin) {
                    if x < blob.minX || x > blob.maxX || y < blob.minY || y > blob.maxY {
                        surroundSum += frame.light(x * step, y * step); surroundCount += 1
                    }
                }
            }
            let contrast = Double(surroundSum) / Double(max(1, surroundCount)) - Double(blob.light) / area
            guard contrast >= rules.contrast else { return nil }
            contrastQuality = min(1, contrast / 80)
        }
        let position = CGPoint(x: Double(blob.sumX) / area * Double(step) / Double(frame.width),
                               y: Double(blob.sumY) / area * Double(step) / Double(frame.height))
        let quality = 0.35 * min(1, fill / 0.75) + 0.25 / sqrt(aspect)
            + 0.2 * min(1, area / 20) + 0.2 * contrastQuality
        return Candidate(position: position, area: area / Double(gridCells), quality: quality,
                         diameterPixels: min(w, h) * Double(step), stretched: mode == .brightBall && aspect > 2.2,
                         blob: blob)
    }

    /// The grid reads one pixel in `step` each way, so its centre moves in small
    /// jumps. Measure the winner again on every pixel of its box: a slow ball then
    /// moves smoothly, and a turn is not mistaken for jitter or the reverse.
    private func refined(_ candidate: Candidate, _ frame: PixelFrame, _ rules: Rules) -> CGPoint {
        let blob = candidate.blob
        let x0 = max(0, (blob.minX - 1) * step), x1 = min(frame.width, (blob.maxX + 2) * step)
        let y0 = max(0, (blob.minY - 1) * step), y1 = min(frame.height, (blob.maxY + 2) * step)
        let pixels = (x1 - x0) * (y1 - y0)
        // A ball this close already covers hundreds of cells and gains nothing.
        guard pixels <= 160_000 else { return candidate.position }
        let stride = pixels > 40_000 ? 2 : 1
        var count = 0, sumX = 0, sumY = 0
        var y = y0
        while y < y1 {
            let span = span(y / step)
            var x = x0
            while x < x1 {
                if span.contains(x / step) && matches(frame, x, y, rules) {
                    count += 1; sumX += x; sumY += y
                }
                x += stride
            }
            y += stride
        }
        guard count >= blob.cells else { return candidate.position }
        return CGPoint(x: Double(sumX) / Double(count) / Double(frame.width),
                       y: Double(sumY) / Double(count) / Double(frame.height))
    }

    private static func distance(_ a: CGPoint, _ b: CGPoint) -> Double { hypot(a.x - b.x, a.y - b.y) }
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
