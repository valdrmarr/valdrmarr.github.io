// Build the same two-path spade and diamond as the game's i-mark symbol.
// The App Store image must be opaque. This script uses no external fonts or assets.
import Foundation
import CoreGraphics
import ImageIO

func export(_ output: URL, side: Int, logo: CGFloat) throws {
    let colors = CGColorSpace(name: CGColorSpace.sRGB)!
    let ctx = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8,
                        bytesPerRow: 0, space: colors, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    let center = CGPoint(x: CGFloat(side) / 2, y: CGFloat(side) / 2)
    let felt = CGGradient(colorSpace: colors, colorComponents: [
        0.13, 0.27, 0.22, 1, 0.049, 0.085, 0.075, 1
    ], locations: [0, 1], count: 2)!
    ctx.drawRadialGradient(felt, startCenter: center, startRadius: 0,
                           endCenter: center, endRadius: 0.65 * CGFloat(side), options: [.drawsAfterEndLocation])
    ctx.translateBy(x: center.x, y: center.y)
    ctx.scaleBy(x: logo / 32, y: -logo / 32)
    ctx.translateBy(x: -16, y: -15)
    ctx.setStrokeColor(red: 0.84, green: 0.68, blue: 0.38, alpha: 0.6)
    for r: CGFloat in [18.5, 19.2] {
        ctx.setLineWidth(r < 19 ? 0.15 : 0.055)
        ctx.strokeEllipse(in: CGRect(x: 16-r, y: 15-r, width: r*2, height: r*2))
    }
    ctx.saveGState()
    ctx.move(to: CGPoint(x: 16, y: 1))
    ctx.addLine(to: CGPoint(x: 29, y: 14))
    ctx.addCurve(to: CGPoint(x: 18, y: 23), control1: CGPoint(x: 35, y: 22), control2: CGPoint(x: 25, y: 30))
    ctx.addLine(to: CGPoint(x: 20.5, y: 29))
    ctx.addLine(to: CGPoint(x: 11.5, y: 29))
    ctx.addLine(to: CGPoint(x: 14, y: 23))
    ctx.addCurve(to: CGPoint(x: 3, y: 14), control1: CGPoint(x: 7, y: 30), control2: CGPoint(x: -3, y: 22))
    ctx.closePath()
    ctx.addLines(between: [CGPoint(x: 11, y: 16), CGPoint(x: 16, y: 10),
                           CGPoint(x: 21, y: 16), CGPoint(x: 16, y: 21)])
    ctx.closePath()
    ctx.clip(using: .evenOdd)
    let gold = CGGradient(colorSpace: colors, colorComponents: [
        0.80, 0.62, 0.34, 1, 1, 0.91, 0.69, 1, 0.78, 0.59, 0.31, 1
    ], locations: [0, 0.46, 1], count: 3)!
    ctx.drawLinearGradient(gold, start: CGPoint(x: 3, y: 2), end: CGPoint(x: 27, y: 30),
                           options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    ctx.restoreGState()
    let destination = CGImageDestinationCreateWithURL(output as CFURL, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(destination, ctx.makeImage()!, nil)
    if !CGImageDestinationFinalize(destination) { throw CocoaError(.fileWriteUnknown) }
}

try export(URL(fileURLWithPath: CommandLine.arguments[1]), side: 1024, logo: 637)
try export(URL(fileURLWithPath: CommandLine.arguments[2]), side: 2732, logo: 340)
