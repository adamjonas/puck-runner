import Foundation

/// In-memory BGRA image shared by the detector and shootout checks.
struct Image {
    let width: Int, height: Int, stride: Int
    var pixels: [UInt8]
    init(width: Int = 320, height: Int = 180) {
        self.width = width; self.height = height
        // Include row padding to catch accidental packed-pixel assumptions.
        stride = width * 4 + 32
        pixels = [UInt8](repeating: 220, count: stride * height)
    }
    mutating func ellipse(_ x: Int, _ y: Int, _ rx: Int, _ ry: Int, _ rgb: (UInt8, UInt8, UInt8) = (180, 210, 30)) {
        for py in max(0, y - ry)...min(height - 1, y + ry) {
            for px in max(0, x - rx)...min(width - 1, x + rx) {
                if pow(Double(px - x) / Double(rx), 2) + pow(Double(py - y) / Double(ry), 2) <= 1 {
                    let i = py * stride + px * 4
                    pixels[i] = rgb.2; pixels[i + 1] = rgb.1; pixels[i + 2] = rgb.0; pixels[i + 3] = 255
                }
            }
        }
    }
    func detect(_ core: inout BallTrackingCore, _ time: Double) -> BallTrackingCore.Detection? {
        pixels.withUnsafeBufferPointer { core.detect(pixels: $0.baseAddress!, width: width, height: height, bytesPerRow: stride, timestamp: time) }
    }
    func select(_ core: inout BallTrackingCore, _ x: Double, _ y: Double) {
        pixels.withUnsafeBufferPointer { core.select(at: CGPoint(x: x, y: y), pixels: $0.baseAddress!, width: width, height: height, bytesPerRow: stride) }
    }
}
