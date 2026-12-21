import Foundation

/// In-memory BGRA image shared by the detector and shootout checks.
struct Image {
    let width: Int, height: Int, stride: Int
    var pixels: [UInt8]
    init(width: Int = 320, height: Int = 180, floor: (UInt8, UInt8, UInt8) = (220, 220, 220)) {
        self.width = width; self.height = height
        // Include row padding to catch accidental packed-pixel assumptions.
        stride = width * 4 + 32
        pixels = [UInt8](repeating: 220, count: stride * height)
        if floor != (220, 220, 220) { rect(0, 0, width, height, floor) }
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
    /// Fill columns `x0..<x1` of rows `y0..<y1`.
    mutating func rect(_ x0: Int, _ y0: Int, _ x1: Int, _ y1: Int, _ rgb: (UInt8, UInt8, UInt8)) {
        for py in max(0, y0)..<min(height, y1) {
            for px in max(0, x0)..<min(width, x1) {
                let i = py * stride + px * 4
                pixels[i] = rgb.2; pixels[i + 1] = rgb.1; pixels[i + 2] = rgb.0; pixels[i + 3] = 255
            }
        }
    }
    func rgb(_ x: Int, _ y: Int) -> (r: Int, g: Int, b: Int) {
        let i = y * stride + x * 4
        return (Int(pixels[i + 2]), Int(pixels[i + 1]), Int(pixels[i]))
    }
    func frame<T>(_ body: (PixelFrame) -> T) -> T {
        pixels.withUnsafeBufferPointer { body(PixelFrame(bgra: $0.baseAddress!, width: width, height: height, bytesPerRow: stride)!) }
    }
    func detect(_ core: inout BallTrackingCore, _ time: Double) -> BallTrackingCore.Detection? {
        frame { core.detect($0, timestamp: time) }
    }
    func select(_ core: inout BallTrackingCore, _ x: Double, _ y: Double) {
        frame { core.select(at: CGPoint(x: x, y: y), in: $0) }
    }
}

/// The same picture the way the camera delivers it: a luma plane and a half-size CbCr plane.
struct PlanarImage {
    let width: Int, height: Int, lumaStride: Int, chromaStride: Int
    let matrix: PixelFrame.Matrix, videoRange: Bool
    var luma: [UInt8], chroma: [UInt8]

    init(_ image: Image, matrix: PixelFrame.Matrix, videoRange: Bool) {
        width = image.width; height = image.height
        self.matrix = matrix; self.videoRange = videoRange
        // Row padding here too.
        lumaStride = width + 24
        chromaStride = (width + 1) / 2 * 2 + 16
        luma = [UInt8](repeating: 0, count: lumaStride * height)
        chroma = [UInt8](repeating: 128, count: chromaStride * ((height + 1) / 2))
        let (kr, kb) = matrix == .bt601 ? (0.299, 0.114) : (0.2126, 0.0722)
        func convert(_ p: (r: Int, g: Int, b: Int)) -> (y: Double, cb: Double, cr: Double) {
            let y = kr * Double(p.r) + (1 - kr - kb) * Double(p.g) + kb * Double(p.b)
            return (y, (Double(p.b) - y) / (2 * (1 - kb)), (Double(p.r) - y) / (2 * (1 - kr)))
        }
        func byte(_ value: Double) -> UInt8 { UInt8(min(255, max(0, value.rounded()))) }
        for y in 0..<height {
            for x in 0..<width {
                let level = convert(image.rgb(x, y)).y
                luma[y * lumaStride + x] = byte(videoRange ? 16 + level * 219 / 255 : level)
            }
        }
        // Each chroma sample is the average of a 2x2 block, as a camera produces it.
        for cy in 0..<(height + 1) / 2 {
            for cx in 0..<(width + 1) / 2 {
                var cb = 0.0, cr = 0.0, n = 0.0
                for y in [cy * 2, min(height - 1, cy * 2 + 1)] {
                    for x in [cx * 2, min(width - 1, cx * 2 + 1)] {
                        let c = convert(image.rgb(x, y))
                        cb += c.cb; cr += c.cr; n += 1
                    }
                }
                let scale = videoRange ? 224.0 / 255 : 1
                chroma[cy * chromaStride + cx * 2] = byte(128 + cb / n * scale)
                chroma[cy * chromaStride + cx * 2 + 1] = byte(128 + cr / n * scale)
            }
        }
    }
    func frame<T>(_ body: (PixelFrame) -> T) -> T {
        luma.withUnsafeBufferPointer { y in
            chroma.withUnsafeBufferPointer { c in
                body(PixelFrame(luma: y.baseAddress!, lumaBytesPerRow: lumaStride, chroma: c.baseAddress!,
                                chromaBytesPerRow: chromaStride, width: width, height: height,
                                matrix: matrix, videoRange: videoRange)!)
            }
        }
    }
    func detect(_ core: inout BallTrackingCore, _ time: Double) -> BallTrackingCore.Detection? {
        frame { core.detect($0, timestamp: time) }
    }
    func select(_ core: inout BallTrackingCore, _ x: Double, _ y: Double) {
        frame { core.select(at: CGPoint(x: x, y: y), in: $0) }
    }
}
