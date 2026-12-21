import Foundation

/// The detector as committed in df6dc40, which reads packed BGRA only.
struct Tracker {
    static let label = "OLD: detector as committed in df6dc40 (closest source to the 18 December phone build)"
    var core = BallTrackingCore()
    mutating func select(_ pixels: [UInt8], x: Double, y: Double) {
        pixels.withUnsafeBufferPointer {
            core.select(at: CGPoint(x: x, y: y), pixels: $0.baseAddress!,
                        width: Scene.width, height: Scene.height, bytesPerRow: Scene.stride)
        }
    }
    mutating func detect(_ pixels: [UInt8], time: Double) -> (position: CGPoint, confidence: Double)? {
        pixels.withUnsafeBufferPointer {
            core.detect(pixels: $0.baseAddress!, width: Scene.width, height: Scene.height,
                        bytesPerRow: Scene.stride, timestamp: time)
        }.map { ($0.position, $0.confidence) }
    }
}
