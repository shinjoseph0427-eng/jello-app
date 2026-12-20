import AVFoundation
import ExpoModulesCore
import QuartzCore
import UIKit

// On-device media work for 3-second clips. Nothing here talks to the network.
//   trimClip      – normalises any recorded/imported video to an H.264 MP4 of at most maxDurationMs,
//                   keeping its orientation and proportions (optionally without sound)
//   posterFrame   – a JPEG still from the clip, orientation applied
//   composeRewind – joins clips into one 9:16 video with fades and text overlays

final class MediaError: GenericException<String> {
  override var reason: String { param }
}

struct RewindClipInput: Record {
  @Field var uri: String = ""
  @Field var caption: String?
}

struct RewindOptions: Record {
  @Field var title: String?
  @Field var subtitle: String?
  @Field var closing: String?
  @Field var muted: Bool = false
}

private let renderSize = CGSize(width: 1080, height: 1920)
private let fade = CMTime(value: 1, timescale: 4)

private func fileURL(_ uri: String) throws -> URL {
  if let url = URL(string: uri), url.scheme != nil { return url }
  if uri.hasPrefix("/") { return URL(fileURLWithPath: uri) }
  throw MediaError("Invalid media location")
}

private func outputURL(_ ext: String) throws -> URL {
  let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("jello-media", isDirectory: true)
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  return folder.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
}

private func orientedSize(_ track: AVAssetTrack) async throws -> CGSize {
  let (natural, transform) = try await track.load(.naturalSize, .preferredTransform)
  let rect = CGRect(origin: .zero, size: natural).applying(transform)
  return CGSize(width: abs(rect.width), height: abs(rect.height))
}

private func export(_ asset: AVAsset, preset: String, videoComposition: AVVideoComposition? = nil) async throws -> URL {
  guard let session = AVAssetExportSession(asset: asset, presetName: preset) else {
    throw MediaError("This video can’t be prepared on this device")
  }
  let output = try outputURL("mp4")
  session.outputURL = output
  session.outputFileType = .mp4
  session.shouldOptimizeForNetworkUse = true
  if let videoComposition { session.videoComposition = videoComposition }
  await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
    session.exportAsynchronously { continuation.resume() }
  }
  guard session.status == .completed else {
    throw MediaError(session.error?.localizedDescription ?? "Couldn’t prepare the video")
  }
  return output
}

private func textLayer(_ text: String, size: CGFloat, weight: UIFont.Weight, frame: CGRect) -> CATextLayer {
  let layer = CATextLayer()
  layer.string = NSAttributedString(string: text, attributes: [
    .font: UIFont.systemFont(ofSize: size, weight: weight),
    .foregroundColor: UIColor.white,
  ])
  layer.alignmentMode = .center
  layer.isWrapped = true
  layer.contentsScale = 2
  layer.frame = frame
  layer.shadowColor = UIColor.black.cgColor
  layer.shadowOpacity = 0.45
  layer.shadowRadius = 10
  layer.shadowOffset = .zero
  return layer
}

// Visible from `start` to `end` (seconds) with short fades, hidden otherwise.
private func show(_ layer: CALayer, from start: Double, to end: Double, total: Double) {
  layer.opacity = 0
  let animation = CAKeyframeAnimation(keyPath: "opacity")
  let fadeSeconds = min(0.3, max(0.05, (end - start) / 4))
  let points = [0, start, start + fadeSeconds, end - fadeSeconds, end, total].map { max(0, min(total, $0)) / total }
  animation.keyTimes = points.map { NSNumber(value: $0) }
  animation.values = [0, 0, 1, 1, 0, 0]
  animation.duration = total
  animation.beginTime = AVCoreAnimationBeginTimeAtZero
  animation.isRemovedOnCompletion = false
  animation.fillMode = .both
  layer.add(animation, forKey: "visibility")
}

public final class JelloMediaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("JelloMedia")

    Function("isAvailable") { true }

    AsyncFunction("trimClip") { (uri: String, maxDurationMs: Double, muted: Bool) async throws -> [String: Any] in
      let asset = AVURLAsset(url: try fileURL(uri))
      let duration = try await asset.load(.duration)
      guard let video = try await asset.loadTracks(withMediaType: .video).first else {
        throw MediaError("This file doesn’t contain a video")
      }
      let limit = CMTime(value: CMTimeValue(max(100, min(maxDurationMs, 3000))), timescale: 1000)
      let range = CMTimeRange(start: .zero, duration: CMTimeMinimum(duration, limit))

      let composition = AVMutableComposition()
      guard let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else {
        throw MediaError("Couldn’t prepare the video")
      }
      try videoTrack.insertTimeRange(range, of: video, at: .zero)
      videoTrack.preferredTransform = try await video.load(.preferredTransform)
      if !muted, let audio = try await asset.loadTracks(withMediaType: .audio).first,
         let audioTrack = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {
        try audioTrack.insertTimeRange(range, of: audio, at: .zero)
      }
      let output = try await export(composition, preset: AVAssetExportPreset1920x1080)
      let size = try await orientedSize(video)
      let bytes = (try? FileManager.default.attributesOfItem(atPath: output.path)[.size] as? NSNumber)?.intValue ?? 0
      return [
        "uri": output.absoluteString,
        "durationMs": Int((range.duration.seconds * 1000).rounded()),
        "width": Int(size.width.rounded()),
        "height": Int(size.height.rounded()),
        "bytes": bytes,
      ]
    }

    AsyncFunction("posterFrame") { (uri: String) async throws -> [String: Any] in
      let asset = AVURLAsset(url: try fileURL(uri))
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      generator.maximumSize = CGSize(width: 1080, height: 1080)
      generator.requestedTimeToleranceBefore = .zero
      generator.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 2)
      let (image, _) = try await generator.image(at: CMTime(value: 1, timescale: 10))
      guard let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.72) else {
        throw MediaError("Couldn’t make a preview image")
      }
      let output = try outputURL("jpg")
      try data.write(to: output)
      return ["uri": output.absoluteString, "width": image.width, "height": image.height, "bytes": data.count]
    }

    AsyncFunction("composeRewind") { (clips: [RewindClipInput], options: RewindOptions) async throws -> [String: Any] in
      guard !clips.isEmpty else { throw MediaError("Nothing to rewind yet") }
      let composition = AVMutableComposition()
      guard let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else {
        throw MediaError("Couldn’t build the Rewind")
      }
      let audioTrack = options.muted ? nil
        : composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
      let layerInstruction = AVMutableVideoCompositionLayerInstruction(assetTrack: videoTrack)
      var cursor = CMTime.zero
      var segments: [(start: Double, end: Double, caption: String?)] = []

      for clip in clips {
        let asset = AVURLAsset(url: try fileURL(clip.uri))
        guard let source = try await asset.loadTracks(withMediaType: .video).first else { continue }
        let length = CMTimeMinimum(try await asset.load(.duration), CMTime(value: 3200, timescale: 1000))
        let range = CMTimeRange(start: .zero, duration: length)
        try videoTrack.insertTimeRange(range, of: source, at: cursor)
        if let audioTrack, let audio = try await asset.loadTracks(withMediaType: .audio).first {
          try? audioTrack.insertTimeRange(range, of: audio, at: cursor)
        }

        // Aspect-fit the clip (with its own orientation) into the 9:16 frame.
        let (natural, preferred) = try await source.load(.naturalSize, .preferredTransform)
        let oriented = CGRect(origin: .zero, size: natural).applying(preferred)
        let scale = min(renderSize.width / abs(oriented.width), renderSize.height / abs(oriented.height))
        let fitted = preferred
          .concatenating(CGAffineTransform(translationX: -oriented.minX, y: -oriented.minY))
          .concatenating(CGAffineTransform(scaleX: scale, y: scale))
          .concatenating(CGAffineTransform(
            translationX: (renderSize.width - abs(oriented.width) * scale) / 2,
            y: (renderSize.height - abs(oriented.height) * scale) / 2))
        layerInstruction.setTransform(fitted, at: cursor)
        let end = cursor + length
        layerInstruction.setOpacityRamp(fromStartOpacity: 0, toEndOpacity: 1, timeRange: CMTimeRange(start: cursor, duration: fade))
        layerInstruction.setOpacityRamp(fromStartOpacity: 1, toEndOpacity: 0, timeRange: CMTimeRange(start: end - fade, duration: fade))
        segments.append((cursor.seconds, end.seconds, clip.caption))
        cursor = end
      }
      guard cursor > .zero else { throw MediaError("These clips couldn’t be read") }

      let instruction = AVMutableVideoCompositionInstruction()
      instruction.timeRange = CMTimeRange(start: .zero, duration: cursor)
      instruction.backgroundColor = UIColor(white: 0.04, alpha: 1).cgColor
      instruction.layerInstructions = [layerInstruction]

      let videoComposition = AVMutableVideoComposition()
      videoComposition.renderSize = renderSize
      videoComposition.frameDuration = CMTime(value: 1, timescale: 30)
      videoComposition.instructions = [instruction]

      let total = cursor.seconds
      let frame = CGRect(origin: .zero, size: renderSize)
      let parent = CALayer()
      parent.frame = frame
      parent.isGeometryFlipped = true
      let videoLayer = CALayer()
      videoLayer.frame = frame
      parent.addSublayer(videoLayer)

      let width = renderSize.width - 160
      if let title = options.title, !title.isEmpty {
        let titleLayer = textLayer(title, size: 72, weight: .bold, frame: CGRect(x: 80, y: 760, width: width, height: 200))
        show(titleLayer, from: 0, to: min(2.2, total * 0.4), total: total)
        parent.addSublayer(titleLayer)
        if let subtitle = options.subtitle, !subtitle.isEmpty {
          let subtitleLayer = textLayer(subtitle, size: 40, weight: .semibold, frame: CGRect(x: 80, y: 960, width: width, height: 80))
          show(subtitleLayer, from: 0, to: min(2.2, total * 0.4), total: total)
          parent.addSublayer(subtitleLayer)
        }
      }
      for segment in segments {
        guard let caption = segment.caption, !caption.isEmpty else { continue }
        let captionLayer = textLayer(caption, size: 38, weight: .bold, frame: CGRect(x: 80, y: 1660, width: width, height: 70))
        show(captionLayer, from: segment.start + 0.15, to: segment.end - 0.15, total: total)
        parent.addSublayer(captionLayer)
      }
      if let closing = options.closing, !closing.isEmpty {
        let dim = CALayer()
        dim.frame = frame
        dim.backgroundColor = UIColor(white: 0.03, alpha: 0.82).cgColor
        show(dim, from: max(0, total - 2), to: total, total: total)
        parent.addSublayer(dim)
        // Quiet end card: "mark\nline" renders as a small wordmark over one calm sentence.
        let lines = closing.components(separatedBy: "\n")
        if lines.count > 1 {
          let markLayer = textLayer(lines[0], size: 34, weight: .semibold, frame: CGRect(x: 80, y: 820, width: width, height: 60))
          show(markLayer, from: max(0, total - 2), to: total, total: total)
          parent.addSublayer(markLayer)
          let lineLayer = textLayer(lines[1...].joined(separator: " "), size: 52, weight: .regular, frame: CGRect(x: 80, y: 890, width: width, height: 180))
          show(lineLayer, from: max(0, total - 2), to: total, total: total)
          parent.addSublayer(lineLayer)
        } else {
          let closingLayer = textLayer(closing, size: 58, weight: .semibold, frame: CGRect(x: 80, y: 840, width: width, height: 200))
          show(closingLayer, from: max(0, total - 2), to: total, total: total)
          parent.addSublayer(closingLayer)
        }
      }
      let mark = textLayer("jello.", size: 30, weight: .semibold, frame: CGRect(x: renderSize.width - 220, y: 90, width: 160, height: 50))
      mark.opacity = 0.85
      parent.addSublayer(mark)
      videoComposition.animationTool = AVVideoCompositionCoreAnimationTool(postProcessingAsVideoLayer: videoLayer, in: parent)

      let output = try await export(composition, preset: AVAssetExportPreset1920x1080, videoComposition: videoComposition)
      return ["uri": output.absoluteString, "durationMs": Int((total * 1000).rounded())]
    }
  }
}
