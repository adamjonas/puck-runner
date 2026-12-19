import Foundation

/// The mask always follows the camera perimeter clockwise. Its transform maps
/// to the player's coordinates, with x increasing to their right and y away
/// from their feet. The protocol uses small y for a pull-back.
struct PlayingSurface {
    // Without an outline the camera faces the player, with their feet at
    // the top of the preview. The preview itself always remains unmirrored.
    static let facingPlayer = PlayingSurface(corners: [
        CGPoint(x: 0, y: 0), CGPoint(x: 1, y: 0), CGPoint(x: 1, y: 1), CGPoint(x: 0, y: 1)
    ], playerEdge: 0)!

    let corners: [CGPoint]
    let playerEdge: Int?
    let swapSides: Bool
    private let forward: [Double]
    private let backward: [Double]

    enum Issue: Equatable {
        case outside, tooClose, flat, tooSmall

        var message: String {
            switch self {
            case .outside: return "Place all four corners inside the picture."
            case .tooClose: return "Two corners are too close. Drag them apart."
            case .flat: return "Drag the inside corner out to form four clear sides."
            case .tooSmall: return "Make the outline larger or move the camera closer."
            }
        }
    }

    static func issue(for corners: [CGPoint]) -> Issue? {
        guard corners.count == 4, corners.allSatisfy({
            $0.x.isFinite && $0.y.isFinite && (0...1).contains($0.x) && (0...1).contains($0.y)
        }) else { return .outside }
        var area = 0.0
        for i in 0..<4 {
            let a = corners[i], b = corners[(i + 1) % 4]
            for other in corners.dropFirst(i + 1) {
                if hypot(a.x - other.x, a.y - other.y) < 0.08 { return .tooClose }
            }
            area += a.x * b.y - b.x * a.y
        }
        for i in 0..<4 {
            if cross(corners[i], corners[(i + 1) % 4], corners[(i + 2) % 4]) <= 0.002 { return .flat }
        }
        return area / 2 < 0.04 ? .tooSmall : nil
    }

    init?(corners: [CGPoint], playerEdge: Int? = nil, swapSides: Bool = false) {
        guard Self.issue(for: corners) == nil else { return nil }
        var unit = [CGPoint(x: 0, y: 0), CGPoint(x: 1, y: 0), CGPoint(x: 1, y: 1), CGPoint(x: 0, y: 1)]
        if let edge = playerEdge {
            guard corners.indices.contains(edge) else { return nil }
            // Walking clockwise in image space, the selected edge runs from
            // the player's near-right corner to their near-left corner.
            let targets = [unit[1], unit[0], unit[3], unit[2]]
            unit = corners.indices.map { i in
                let p = targets[(i - edge + 4) % 4]
                return CGPoint(x: swapSides ? 1 - p.x : p.x, y: p.y)
            }
        } else {
            // Keep the original ordered initializer for camera-space callers.
            guard corners[0].x < corners[1].x, corners[3].x < corners[2].x,
                  corners[0].y < corners[3].y, corners[1].y < corners[2].y else { return nil }
        }
        guard let forward = Self.solve(corners, unit), let backward = Self.solve(unit, corners) else { return nil }
        self.corners = corners
        self.playerEdge = playerEdge
        self.swapSides = swapSides
        self.forward = forward
        self.backward = backward
    }

    func contains(_ point: CGPoint) -> Bool {
        (0..<4).allSatisfy { Self.cross(corners[$0], corners[($0 + 1) % 4], point) >= -1e-8 }
    }
    func normalized(_ point: CGPoint) -> CGPoint { Self.project(point, forward) }
    func preview(_ point: CGPoint) -> CGPoint { Self.project(point, backward) }
    private static func cross(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint) -> Double {
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    }
    private static func project(_ p: CGPoint, _ h: [Double]) -> CGPoint {
        let denominator = h[6] * p.x + h[7] * p.y + 1
        return CGPoint(x: (h[0] * p.x + h[1] * p.y + h[2]) / denominator,
                       y: (h[3] * p.x + h[4] * p.y + h[5]) / denominator)
    }
    private static func solve(_ source: [CGPoint], _ target: [CGPoint]) -> [Double]? {
        var matrix: [[Double]] = []
        for (p, q) in zip(source, target) {
            matrix.append([p.x, p.y, 1, 0, 0, 0, -q.x * p.x, -q.x * p.y, q.x])
            matrix.append([0, 0, 0, p.x, p.y, 1, -q.y * p.x, -q.y * p.y, q.y])
        }
        for col in 0..<8 {
            let pivot = (col..<8).max { abs(matrix[$0][col]) < abs(matrix[$1][col]) }!
            guard abs(matrix[pivot][col]) > 1e-9 else { return nil }
            matrix.swapAt(col, pivot)
            let divisor = matrix[col][col]
            for j in col...8 { matrix[col][j] /= divisor }
            for row in 0..<8 where row != col {
                let factor = matrix[row][col]
                for j in col...8 { matrix[row][j] -= factor * matrix[col][j] }
            }
        }
        let result = matrix.map { $0[8] }
        return result.allSatisfy(\.isFinite) ? result : nil
    }
}

/// Points stay in tap order for undo and drag gestures. Sort only the perimeter,
/// so a different starting corner, winding or zigzag never changes the controls.
struct PlayingAreaDraft {
    private(set) var points: [CGPoint] = []
    private(set) var order: [Int] = []
    private(set) var playerEdge: Int?
    private(set) var swapSides = false
    private(set) var issue: PlayingSurface.Issue?
    private(set) var surface: PlayingSurface?

    init(_ previous: PlayingSurface? = nil) {
        if let previous {
            points = previous.corners
            order = Array(points.indices)
            playerEdge = previous.playerEdge
            swapSides = previous.swapSides
            surface = previous
        }
    }

    var outline: [CGPoint] { order.map { points[$0] } }

    // Hit-test in screen points so portrait sensor dimensions and perspective
    // don't change which visible handle or side is closest to the finger.
    func handle(at tap: CGPoint, size: CGSize) -> Int? {
        func distance(_ i: Int) -> CGFloat {
            hypot(tap.x - points[i].x * size.width, tap.y - points[i].y * size.height)
        }
        guard let i = points.indices.min(by: { distance($0) < distance($1) }), distance(i) <= 22 else { return nil }
        return i
    }

    func edge(at tap: CGPoint, size: CGSize) -> Int? {
        guard issue == nil, order.count == 4 else { return nil }
        let image = outline.map { CGPoint(x: $0.x * size.width, y: $0.y * size.height) }
        var best: Int?
        var minimum = CGFloat(36)
        for i in image.indices {
            let a = image[i], b = image[(i + 1) % 4]
            let dx = b.x - a.x, dy = b.y - a.y
            let t = ((tap.x - a.x) * dx + (tap.y - a.y) * dy) / max(1, dx * dx + dy * dy)
            let clamped = min(1, max(0, t))
            let distance = hypot(tap.x - a.x - dx * clamped, tap.y - a.y - dy * clamped)
            if distance < minimum { minimum = distance; best = i }
        }
        return best
    }

    mutating func place(_ point: CGPoint) {
        guard points.count < 4, point.x.isFinite, point.y.isFinite else { return }
        points.append(point)
        rebuild()
    }

    mutating func move(_ index: Int, to point: CGPoint) {
        guard points.indices.contains(index), point.x.isFinite, point.y.isFinite else { return }
        points[index] = CGPoint(x: min(1, max(0, point.x)), y: min(1, max(0, point.y)))
        rebuild()
    }

    mutating func undo() {
        guard !points.isEmpty else { return }
        points.removeLast()
        rebuild()
    }

    mutating func chooseEdge(_ index: Int) {
        guard issue == nil, order.count == 4, order.indices.contains(index) else { return }
        playerEdge = index
        updateSurface()
    }

    mutating func flipSides() {
        guard playerEdge != nil else { return }
        swapSides.toggle()
        updateSurface()
    }

    private mutating func rebuild() {
        let oldOrder = order
        order = []
        issue = nil
        surface = nil
        guard points.count == 4 else {
            playerEdge = nil
            swapSides = false
            return
        }
        let center = CGPoint(x: points.reduce(0) { $0 + $1.x / 4 }, y: points.reduce(0) { $0 + $1.y / 4 })
        let angles = points.map { atan2($0.y - center.y, $0.x - center.x) }
        order = points.indices.sorted { angles[$0] < angles[$1] }
        // Keep the same two physical handles selected across the angle wrap.
        if let edge = playerEdge {
            playerEdge = order.indices.first {
                order[$0] == oldOrder[edge] && order[($0 + 1) % 4] == oldOrder[(edge + 1) % 4]
            }
        }
        issue = PlayingSurface.issue(for: outline)
        updateSurface()
    }

    private mutating func updateSurface() {
        guard issue == nil, let edge = playerEdge else { surface = nil; return }
        surface = PlayingSurface(corners: outline, playerEdge: edge, swapSides: swapSides)
        if surface == nil { issue = .flat }
    }
}
