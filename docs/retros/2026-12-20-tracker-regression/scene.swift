import Foundation

// Simulated camera frames for running two versions of the ball detector on identical input.
// Built and run by compare.sh. Not part of the app or of its tests.

/// One dim-room scene: a ball stickhandled over a floor whose colour is near the ball's.
/// Frames are 640x360 BGRA. The detector samples every 2nd pixel of that, which is the
/// same 320x180 grid it uses on the phone's 1280x720 picture.
struct Scene {
    var ball: (h: Double, s: Double, v: Double)
    var floor: (h: Double, s: Double, v: Double)
    /// Sensor noise: standard deviation of each colour channel, on the 0-255 scale.
    var noise: Double
    /// 10 px here is a ball 20 px across, 40 px on the phone.
    var ballRadius = 10
    static let width = 640, height = 360, stride = 640 * 4 + 32

    static func rgb(_ c: (h: Double, s: Double, v: Double)) -> (Double, Double, Double) {
        let k = { (n: Double) -> Double in
            let t = (n + c.h / 60).truncatingRemainder(dividingBy: 6)
            return c.v - c.v * c.s * max(0, min(t, 4 - t, 1))
        }
        return (k(5) * 255, k(3) * 255, k(1) * 255)
    }

    /// The ball's centre in frame `index` at 60 frames a second: a 1.5 Hz side-to-side stickhandle.
    func truth(_ index: Int) -> (x: Double, y: Double) {
        let t = Double(index) / 60
        return (0.5 + 0.30 * sin(2 * .pi * 1.5 * t), 0.5 + 0.10 * sin(2 * .pi * 0.4 * t))
    }

    func render(_ index: Int, into pixels: inout [UInt8], rng: inout UInt64) {
        let (fr, fg, fb) = Scene.rgb(floor), (br, bg, bb) = Scene.rgb(ball)
        let p = truth(index)
        let cx = p.x * Double(Scene.width), cy = p.y * Double(Scene.height)
        let r2 = Double(ballRadius * ballRadius)
        // The sum of four random bytes is close to a bell curve with a standard deviation of 147.8.
        let scale = noise / 147.8
        @inline(__always) func bell(_ bits: UInt64) -> Double {
            Double(Int(bits & 255) + Int((bits >> 8) & 255) + Int((bits >> 16) & 255) + Int((bits >> 24) & 255) - 510) * scale
        }
        @inline(__always) func byte(_ v: Double) -> UInt8 { UInt8(max(0, min(255, v.rounded()))) }
        for y in 0..<Scene.height {
            let dy = Double(y) - cy
            for x in 0..<Scene.width {
                let dx = Double(x) - cx
                let onBall = dx * dx + dy * dy <= r2
                rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17
                let a = rng
                rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17
                let b = rng
                let i = y * Scene.stride + x * 4
                pixels[i] = byte((onBall ? bb : fb) + bell(a))
                pixels[i + 1] = byte((onBall ? bg : fg) + bell(a >> 32))
                pixels[i + 2] = byte((onBall ? br : fr) + bell(b))
                pixels[i + 3] = 255
            }
        }
    }
}

struct Result {
    var right = 0, wrong = 0
    var wrongConfidence: [Double] = []
}

/// Five seconds of play. Every detector gets the same frames, noise included.
func run(_ scene: Scene, frames: Int) -> Result {
    var tracker = Tracker()
    var pixels = [UInt8](repeating: 0, count: Scene.stride * Scene.height)
    var rng: UInt64 = 0x9E3779B97F4A7C15
    var result = Result()
    for index in 0..<frames {
        scene.render(index, into: &pixels, rng: &rng)
        let truth = scene.truth(index)
        // The player taps the ball once, as in the app.
        if index == 0 { tracker.select(pixels, x: truth.x, y: truth.y) }
        guard let found = tracker.detect(pixels, time: 100 + Double(index) / 60) else { continue }
        // Right: within 3% of the picture of where the ball is.
        if hypot(found.position.x - truth.x, found.position.y - truth.y) < 0.03 { result.right += 1 }
        else { result.wrong += 1; result.wrongConfidence.append(found.confidence) }
    }
    return result
}

@main struct Main {
    static func main() {
        let frames = 300
        let floors = [0.16, 0.18, 0.20, 0.22, 0.24, 0.26, 0.28], noises = [3.0, 4, 5, 6, 7, 8]
        var wrongConfidence: [Double] = []
        print(Tracker.label)
        print("  % of frames right (% reporting a wrong place)")
        print("  floor saturation   noise:" + noises.map { String(format: "%10.0f", $0) }.joined())
        for saturation in floors {
            var row = String(format: "  %.2f                     ", saturation)
            for noise in noises {
                let result = run(Scene(ball: (58, 0.62, 0.45), floor: (38, saturation, 0.32), noise: noise), frames: frames)
                row += String(format: " %3.0f (%3.0f)", 100 * Double(result.right) / Double(frames),
                              100 * Double(result.wrong) / Double(frames))
                wrongConfidence += result.wrongConfidence
            }
            print(row)
        }
        wrongConfidence.sort()
        if !wrongConfidence.isEmpty {
            print(String(format: "  confidence sent with a wrong place: median %.2f, lowest tenth %.2f",
                         wrongConfidence[wrongConfidence.count / 2], wrongConfidence[wrongConfidence.count / 10]))
        }
    }
}
