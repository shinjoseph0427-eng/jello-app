const fs = require('node:fs');
const path = require('node:path');

const cameraRoot = path.dirname(require.resolve('expo-camera/package.json'));

function patch(file, edits, directory = 'Current') {
  const target = path.join(cameraRoot, 'ios', directory, file);
  let source = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
  for (const [before, after] of edits) {
    if (source.includes(after)) continue;
    if (!source.includes(before)) throw new Error(`Expo Camera patch no longer matches ${file}`);
    source = source.replace(before, () => after);
  }
  fs.writeFileSync(target, source);
}

patch('CameraView.swift', [
  [
    `  public override class var layerClass: AnyClass {
    AVCaptureVideoPreviewLayer.self
  }

  internal var previewLayer: AVCaptureVideoPreviewLayer {
    // swiftlint:disable:next force_cast
    layer as! AVCaptureVideoPreviewLayer
  }`,
    `  internal let previewLayer = AVCaptureVideoPreviewLayer()

  public override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    previewLayer.frame = bounds
    CATransaction.commit()
  }`,
  ],
  [
    '    previewLayer.needsDisplayOnBoundsChange = true',
    '    previewLayer.needsDisplayOnBoundsChange = true\n    layer.insertSublayer(previewLayer, at: 0)',
  ],
  [
    `      DispatchQueue.main.async {
        self.onCameraReady()
      }`,
    `      let running = self.session.isRunning
      let photoConnected = self.sessionManager.currentPhotoOutput?.connection(with: .video)?.isActive == true
      DispatchQueue.main.async {
        if running && photoConnected {
          self.onCameraReady()
        } else {
          self.onMountError(["message": "Camera session unavailable (running: \\(running), photo connection active: \\(photoConnected))."])
        }
      }`,
  ],
]);

patch('CameraSessionManager.swift', [[
  `    photoOutput.isResponsiveCaptureEnabled = true
    if photoOutput.isFastCapturePrioritizationSupported {
      photoOutput.isFastCapturePrioritizationEnabled = true
    }`,
  `    photoOutput.isResponsiveCaptureEnabled = false
    if photoOutput.isFastCapturePrioritizationSupported {
      photoOutput.isFastCapturePrioritizationEnabled = false
    }`,
], [
  // Jello zoom: the zoom prop (0...1) maps logarithmically onto 1x...min(device max, 10x),
  // so JS can compute the shown factor as 10^zoom. The stock curve runs up to ~100x digital.
  `      let minZoom = 1.0
      device.videoZoomFactor = minZoom * pow(device.activeFormat.videoMaxZoomFactor / minZoom, delegate.zoom)`,
  `      let jelloZoomCap = min(device.activeFormat.videoMaxZoomFactor, 10.0)
      device.videoZoomFactor = max(1.0, min(jelloZoomCap, pow(10.0, min(max(delegate.zoom, 0), 1))))`,
]]);

// Android uses the same zoom contract as iOS: 0...1 maps onto 1x...min(device max, 10x).
(function patchAndroidZoom() {
  const target = path.join(cameraRoot, 'android', 'src', 'main', 'java', 'expo', 'modules', 'camera', 'ExpoCameraView.kt');
  let source = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
  const before = '    val targetZoomRatio = max(1f, min(maxZoomRatio, value.coerceIn(0f, 1f) * maxZoomRatio))';
  const after = '    val targetZoomRatio = max(1f, min(min(maxZoomRatio, 10f), Math.pow(10.0, value.coerceIn(0f, 1f).toDouble()).toFloat()))';
  if (source.includes(after)) return;
  if (!source.includes(before)) throw new Error('Expo Camera patch no longer matches ExpoCameraView.kt');
  fs.writeFileSync(target, source.replace(before, () => after));
})();

patch('CameraPhotoCapture.swift', [[
  `    if error != nil {
      continuation.resume(throwing: CameraImageCaptureException())`,
  `    if let error = error as NSError? {
      NSLog("[JelloCamera] Capture failed (%@ %ld): %@", error.domain, error.code, error.localizedDescription)
      continuation.resume(throwing: error)`,
]]);

patch('CameraViewModule.swift', [[
  '      Prop("active")',
  `      Prop("jelloPreviewFilter") { (view: CameraView, filter: String?) in
        view.setJelloPreviewFilter(filter ?? "Original")
      }

      Prop("active")`,
]], '');

patch('CameraView.swift', [
  ['import CoreMotion', 'import CoreMotion\nimport CoreImage'],
  [
    '  var mirror = false',
    `  private let jelloPreview = JelloFilteredPreview()
  private var jelloVideoOutput: AVCaptureVideoDataOutput?

  func setJelloPreviewFilter(_ name: String) {
    jelloPreview.requestedFilter = name
    jelloPreview.imageLayer.isHidden = true
    jelloPreview.imageLayer.contents = nil
    if jelloPreview.imageLayer.superlayer == nil {
      layer.addSublayer(jelloPreview.imageLayer)
    }
    let mirrored = mirror
    sessionQueue.async { [weak self] in
      guard let self, let session = self.session else { return }
      self.jelloPreview.filterName = name
      if name == "Original" {
        if let output = self.jelloVideoOutput {
          session.removeOutput(output)
          self.jelloVideoOutput = nil
        }
        return
      }
      if self.jelloVideoOutput == nil {
        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        guard session.canAddOutput(output) else { return }
        session.addOutput(output)
        self.jelloVideoOutput = output
        output.setSampleBufferDelegate(self.jelloPreview, queue: self.sessionQueue)
      }
      if let connection = self.jelloVideoOutput?.connection(with: .video) {
        if connection.isVideoOrientationSupported { connection.videoOrientation = .portrait }
        if connection.isVideoMirroringSupported {
          connection.automaticallyAdjustsVideoMirroring = false
          connection.isVideoMirrored = mirrored
        }
      }
    }
  }

  var mirror = false`,
  ],
]);

patch('CameraView.swift', [[
  'import CoreImage',
  `import CoreImage

private final class JelloFilteredPreview: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
  let imageLayer = CALayer()
  var filterName = "Original"
  var requestedFilter = "Original"
  private let context = CIContext()
  private var lastFrame: CFTimeInterval = 0

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    let now = CACurrentMediaTime()
    guard filterName != "Original", now - lastFrame >= 1.0 / 24,
          let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    lastFrame = now
    var image = CIImage(cvPixelBuffer: buffer)
    let factor = min(1, 720 / max(image.extent.width, image.extent.height))
    image = image.transformed(by: CGAffineTransform(scaleX: factor, y: factor))
    let renderedFilter = filterName
    let values: (Double, Double, Double)
    switch renderedFilter {
    case "Inkwell": values = (0, 0.07, 1.1)
    case "Lo-fi": values = (1.1, 0, 1.5)
    case "Hudson": values = (1.1, 0.10, 0.9)
    case "Brooklyn": values = (1, 0.05, 0.9)
    default: return
    }
    image = image.applyingFilter("CIColorControls", parameters: [
      kCIInputSaturationKey: values.0, kCIInputBrightnessKey: values.1, kCIInputContrastKey: values.2
    ])
    guard let rendered = context.createCGImage(image, from: image.extent) else { return }
    DispatchQueue.main.async { [weak self] in
      guard let self, self.requestedFilter == renderedFilter,
            let parent = self.imageLayer.superlayer else { return }
      let layer = self.imageLayer
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      layer.frame = parent.bounds
      layer.contentsGravity = .resizeAspectFill
      layer.contents = rendered
      layer.isHidden = false
      CATransaction.commit()
    }
  }
}`,
]]);
