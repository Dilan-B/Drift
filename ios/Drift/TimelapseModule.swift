//
// TimelapseModule.swift
// Drift — turns the stills from a recorded session into a short clip, and
// plays it back.
//
// The camera itself is react-native-vision-camera (RecordScreen.jsx), which
// saves one still every few seconds. Filming the whole session instead would
// cost gigabytes and a flat battery for a ten-second result.
//
import AVFoundation
import React
import UIKit

@objc(TimelapseModule)
class TimelapseModule: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { return false }

  private static let size = CGSize(width: 720, height: 1280)
  private static let clipSeconds = 10.0

  /// frames: file paths in order. times: elapsed text drawn on each one.
  @objc func make(_ frames: [String], times: [String], title: String, output: String,
                  resolver resolve: @escaping RCTPromiseResolveBlock,
                  rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        try Self.write(frames: frames, times: times, title: title, to: URL(fileURLWithPath: output))
        resolve(true)
      } catch {
        reject("timelapse_failed", error.localizedDescription, error)
      }
    }
  }

  /// A smaller copy for posting to friends.
  @objc func shrink(_ input: String, output: String,
                    resolver resolve: @escaping RCTPromiseResolveBlock,
                    rejecter reject: @escaping RCTPromiseRejectBlock) {
    let url = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: url)
    guard let export = AVAssetExportSession(asset: AVURLAsset(url: URL(fileURLWithPath: input)), presetName: AVAssetExportPreset960x540) else {
      reject("shrink_failed", "No exporter", nil)
      return
    }
    export.outputURL = url
    export.outputFileType = .mp4
    export.shouldOptimizeForNetworkUse = true
    export.fileLengthLimit = 2_000_000 // the preset alone keeps the bitrate of the original
    export.exportAsynchronously {
      if export.status == .completed { resolve(true) } else { reject("shrink_failed", export.error?.localizedDescription, export.error) }
    }
  }

  private static func fail(_ text: String) -> NSError {
    NSError(domain: "Timelapse", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
  }

  private static func write(frames: [String], times: [String], title: String, to url: URL) throws {
    guard !frames.isEmpty else { throw fail("No frames") }
    try? FileManager.default.removeItem(at: url)
    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: size.width, AVVideoHeightKey: size.height,
      AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 5_000_000],
    ])
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: size.width, kCVPixelBufferHeightKey as String: size.height,
    ])
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? fail("Couldn't start") }
    writer.startSession(atSourceTime: .zero)

    // About ten seconds, but never a slideshow and never faster than 30fps.
    let fps = min(30.0, max(6.0, Double(frames.count) / clipSeconds))
    var written = 0
    for (i, path) in frames.enumerated() {
      try autoreleasepool {
        guard let image = UIImage(contentsOfFile: path), let pool = adaptor.pixelBufferPool else { return }
        while !input.isReadyForMoreMediaData {
          if writer.status == .failed { throw writer.error ?? fail("Writer failed") }
          Thread.sleep(forTimeInterval: 0.005)
        }
        var made: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
        guard let buffer = made else { throw fail("Out of memory") }
        draw(image, time: i < times.count ? times[i] : "", title: title, into: buffer)
        guard adaptor.append(buffer, withPresentationTime: CMTime(seconds: Double(written) / fps, preferredTimescale: 600)) else {
          throw writer.error ?? fail("Couldn't add a frame")
        }
        written += 1
      }
    }
    guard written > 0 else { writer.cancelWriting(); throw fail("No readable frames") }
    input.markAsFinished()
    writer.endSession(atSourceTime: CMTime(seconds: Double(written) / fps, preferredTimescale: 600))
    let done = DispatchSemaphore(value: 0)
    writer.finishWriting { done.signal() }
    done.wait()
    if writer.status != .completed { throw writer.error ?? fail("Couldn't finish") }
  }

  private static func draw(_ image: UIImage, time: String, title: String, into buffer: CVPixelBuffer) {
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    guard let ctx = CGContext(
      data: CVPixelBufferGetBaseAddress(buffer), width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return }
    // UIKit draws from the top left; Core Graphics from the bottom left.
    ctx.translateBy(x: 0, y: size.height)
    ctx.scaleBy(x: 1, y: -1)
    UIGraphicsPushContext(ctx)
    defer { UIGraphicsPopContext() }

    let k = max(size.width / image.size.width, size.height / image.size.height)
    let w = image.size.width * k, h = image.size.height * k
    image.draw(in: CGRect(x: (size.width - w) / 2, y: (size.height - h) / 2, width: w, height: h))

    // A shadow at the foot, so the words read over any scene.
    if let fade = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(),
                             colors: [UIColor.clear.cgColor, UIColor.black.withAlphaComponent(0.62).cgColor] as CFArray, locations: [0, 1]) {
      ctx.drawLinearGradient(fade, start: CGPoint(x: 0, y: size.height - 330), end: CGPoint(x: 0, y: size.height), options: [])
    }
    let line = NSMutableParagraphStyle()
    line.lineBreakMode = .byTruncatingTail
    func font(_ pt: CGFloat, _ weight: UIFont.Weight) -> UIFont {
      let base = UIFont.monospacedDigitSystemFont(ofSize: pt, weight: weight)
      return base.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: pt) } ?? base
    }
    let white = UIColor.white
    (time as NSString).draw(at: CGPoint(x: 44, y: size.height - 190), withAttributes: [.font: font(78, .heavy), .foregroundColor: white])
    (title as NSString).draw(in: CGRect(x: 46, y: size.height - 92, width: size.width - 270, height: 44),
                             withAttributes: [.font: font(32, .semibold), .foregroundColor: white.withAlphaComponent(0.9), .paragraphStyle: line])
    let mark = "DRIFT" as NSString
    let look: [NSAttributedString.Key: Any] = [.font: font(32, .black), .foregroundColor: white, .kern: 2]
    mark.draw(at: CGPoint(x: size.width - 44 - mark.size(withAttributes: look).width, y: size.height - 92), withAttributes: look)
  }
}

/// A silent, looping player for one local clip.
class TimelapsePlayerView: UIView {
  override class var layerClass: AnyClass { AVPlayerLayer.self }
  private var player: AVQueuePlayer?
  private var looper: AVPlayerLooper?

  @objc var source: NSString? {
    didSet {
      guard source != oldValue else { return }
      looper = nil
      player?.pause()
      guard let source = source as String?, !source.isEmpty else { return }
      let url = source.hasPrefix("file:") ? URL(string: source) : URL(fileURLWithPath: source)
      guard let url = url else { return }
      let queue = AVQueuePlayer()
      queue.isMuted = true
      queue.preventsDisplaySleepDuringVideoPlayback = false
      looper = AVPlayerLooper(player: queue, templateItem: AVPlayerItem(url: url))
      player = queue
      let layer = self.layer as? AVPlayerLayer
      layer?.videoGravity = .resizeAspectFill
      layer?.player = queue
      queue.play()
    }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    // iOS pauses players in the background and leaves them paused.
    NotificationCenter.default.addObserver(self, selector: #selector(resume), name: UIApplication.didBecomeActiveNotification, object: nil)
  }
  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  @objc private func resume() { if window != nil { player?.play() } }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { player?.pause() } else { player?.play() }
  }
}

@objc(TimelapsePlayerManager)
class TimelapsePlayerManager: RCTViewManager {
  override static func requiresMainQueueSetup() -> Bool { return true }
  override func view() -> UIView! { return TimelapsePlayerView() }
}
