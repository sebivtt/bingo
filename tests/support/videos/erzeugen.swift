// Erzeugt die erfundenen Testvideos in diesem Ordner (Issue #10), so aufgebaut wie Videos der iPhone-Kamera: MOV mit
// Bild, Ton, Ortsangabe im Kopf und einer eigenen Spur mit Ortsangaben. Nur auf dem Mac, von Hand:
// `swift tests/support/videos/erzeugen.swift tests/support/videos`
import AVFoundation

let mark = "ERFUNDENER-ORT-47N-11E"
let folder = URL(fileURLWithPath: CommandLine.arguments[1])

func item(_ id: AVMetadataIdentifier, _ value: String) -> AVMetadataItem {
  let item = AVMutableMetadataItem()
  item.identifier = id
  item.dataType = kCMMetadataBaseDataType_UTF8 as String
  item.value = value as NSString
  return item
}

func make(_ name: String, seconds: Int) {
  let url = folder.appendingPathComponent(name)
  try? FileManager.default.removeItem(at: url)
  let writer = try! AVAssetWriter(outputURL: url, fileType: .mov)
  writer.metadata = [
    item(.quickTimeMetadataLocationISO6709, mark), item(.quickTimeMetadataModel, "Erfundenes Handy"),
    item(.quickTimeUserDataLocationISO6709, mark),
  ]
  let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 320, AVVideoHeightKey: 240,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 8000, AVVideoMaxKeyFrameIntervalKey: 50],
  ])
  video.transform = CGAffineTransform(rotationAngle: .pi / 2)
  let pixels = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: 320, kCVPixelBufferHeightKey as String: 240,
  ])
  let audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [
    AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 22050, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 16000,
  ])
  var format: CMFormatDescription?
  CMMetadataFormatDescriptionCreateWithMetadataSpecifications(allocator: nil, metadataType: kCMMetadataFormatType_Boxed, metadataSpecifications: [[
    kCMMetadataFormatDescriptionMetadataSpecificationKey_Identifier as String: AVMetadataIdentifier.quickTimeMetadataLocationISO6709.rawValue,
    kCMMetadataFormatDescriptionMetadataSpecificationKey_DataType as String: kCMMetadataBaseDataType_UTF8 as String,
  ]] as CFArray, formatDescriptionOut: &format)
  let places = AVAssetWriterInput(mediaType: .metadata, outputSettings: nil, sourceFormatHint: format)
  let placeGroups = AVAssetWriterInputMetadataAdaptor(assetWriterInput: places)
  for input in [video, audio, places] { input.expectsMediaDataInRealTime = false; writer.add(input) }
  writer.startWriting()
  writer.startSession(atSourceTime: .zero)

  var description: AudioStreamBasicDescription = AudioStreamBasicDescription(mSampleRate: 22050, mFormatID: kAudioFormatLinearPCM, mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, mBytesPerPacket: 2, mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1, mBitsPerChannel: 16, mReserved: 0)
  var audioFormat: CMAudioFormatDescription?
  CMAudioFormatDescriptionCreate(allocator: nil, asbd: &description, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &audioFormat)
  func wait(_ input: AVAssetWriterInput) { while !input.isReadyForMoreMediaData { usleep(2000) } }
  // Bild, Ton und Orte gleichzeitig: Der Schreiber verschachtelt sie und wartet sonst auf die jeweils anderen.
  let group = DispatchGroup()
  func write(_ input: AVAssetWriterInput, _ append: @escaping (Int) -> Void) {
    DispatchQueue.global().async(group: group) {
      for second in 0..<seconds { append(second) }
      input.markAsFinished()
    }
  }
  write(video) { second in
    for frame in 0..<5 {
      wait(video)
      var buffer: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, pixels.pixelBufferPool!, &buffer)
      CVPixelBufferLockBaseAddress(buffer!, [])
      memset(CVPixelBufferGetBaseAddress(buffer!)!, Int32(120 + (second % 2) * 60), CVPixelBufferGetDataSize(buffer!))
      CVPixelBufferUnlockBaseAddress(buffer!, [])
      pixels.append(buffer!, withPresentationTime: CMTime(value: CMTimeValue(second * 5 + frame), timescale: 5))
    }
  }
  write(audio) { second in
    wait(audio)
    let samples = (0..<22050).map { Int16(3000 * sin(Double($0) * 2 * .pi * 440 / 22050)) }
    var block: CMBlockBuffer?
    CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: 44100, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: 44100, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
    _ = samples.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block!, offsetIntoDestination: 0, dataLength: 44100) }
    var sample: CMSampleBuffer?
    CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: block!, formatDescription: audioFormat!, sampleCount: 22050, presentationTimeStamp: CMTime(value: CMTimeValue(second * 22050), timescale: 22050), packetDescriptions: nil, sampleBufferOut: &sample)
    audio.append(sample!)
  }
  write(places) { second in
    wait(places)
    placeGroups.append(AVTimedMetadataGroup(items: [item(.quickTimeMetadataLocationISO6709, mark)], timeRange: CMTimeRange(start: CMTime(value: CMTimeValue(second), timescale: 1), duration: CMTime(value: 1, timescale: 1))))
  }
  group.wait()
  writer.endSession(atSourceTime: CMTime(value: CMTimeValue(seconds), timescale: 1))
  let done = DispatchSemaphore(value: 0)
  writer.finishWriting { done.signal() }
  done.wait()
  print(name, writer.status == .completed ? "fertig" : "gescheitert: \(String(describing: writer.error))")
}

make("fahrt-25s.mov", seconds: 25)
make("fahrt-45s.mov", seconds: 45)
