import Foundation

/// A detector that reads a `PixelFrame`. With the argument `ycbcr` it is given the
/// camera's own layout, converted from the same frames by the test suite's `PlanarImage`.
struct Tracker {
    static let planar = CommandLine.arguments.contains("ycbcr")
    static var label: String { "NEW: detector under test, " + (planar ? "camera YCbCr layout" : "BGRA layout") }
    var core = BallTrackingCore()
    private func image(_ pixels: [UInt8]) -> Image {
        var image = Image(width: Scene.width, height: Scene.height)
        image.pixels = pixels
        return image
    }
    mutating func select(_ pixels: [UInt8], x: Double, y: Double) {
        if Self.planar { PlanarImage(image(pixels), matrix: .bt601, videoRange: false).select(&core, x, y) }
        else { image(pixels).select(&core, x, y) }
    }
    mutating func detect(_ pixels: [UInt8], time: Double) -> (position: CGPoint, confidence: Double)? {
        let found = Self.planar ? PlanarImage(image(pixels), matrix: .bt601, videoRange: false).detect(&core, time)
            : image(pixels).detect(&core, time)
        return found.map { ($0.position, $0.confidence) }
    }
}
