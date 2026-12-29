import AVFoundation
import ExpoVideo

/// Lets expo-video play a vault video without a decrypted file on disk. openVideo hands the
/// player an address with our own scheme; expo-video asks here how to load it, and every part
/// AVFoundation then requests is decrypted in memory from the encrypted file.
final class VaultVideoTransport: VideoAssetTransportProvider {
  static let shared = VaultVideoTransport()
  static let scheme = "pvv-video"

  let identifier = "com.jellydock.privatevault.video"
  let priority = 100

  private let lock = NSLock()
  private var current: (url: URL, loader: VaultVideoLoader)?

  /// The address of [stream] for the player. A new one each time, so an old player can never
  /// reach a newer video.
  func open(_ stream: VaultStream, quickTime: Bool) -> URL {
    let url = URL(string: "\(Self.scheme)://\(UUID().uuidString.lowercased())/video.\(quickTime ? "mov" : "mp4")")!
    let loader = VaultVideoLoader(stream, contentType: quickTime ? AVFileType.mov.rawValue : AVFileType.mp4.rawValue)
    lock.lock()
    let old = current
    current = (url, loader)
    lock.unlock()
    old?.loader.stream.close()
    return url
  }

  func close() {
    lock.lock()
    let old = current
    current = nil
    lock.unlock()
    old?.loader.stream.close()
  }

  /// Closes [address] if it is still the open one; a newer video stays open.
  func close(only address: String) {
    lock.lock()
    let old = current?.url.absoluteString == address ? current : nil
    if old != nil { current = nil }
    lock.unlock()
    old?.loader.stream.close()
  }

  func makeLoadPlan(for source: VideoAssetSourceDescriptor) -> VideoAssetLoadPlan? {
    guard source.url.scheme == Self.scheme else { return nil }
    lock.lock()
    defer { lock.unlock() }
    // Closed meanwhile: no loader, so the player reports an error for this address.
    guard let current, current.url == source.url else { return nil }
    return VideoAssetLoadPlan(
      assetURL: source.url,
      reportedContentTypeHint: .progressive,
      resourceLoaderDelegate: current.loader,
      resourceLoaderQueue: current.loader.queue,
      retainedObjects: [current.loader]
    )
  }
}

final class VaultVideoLoader: NSObject, AVAssetResourceLoaderDelegate {
  let stream: VaultStream
  let queue = DispatchQueue(label: "com.jellydock.privatevault.video", qos: .userInitiated)
  private let contentType: String

  init(_ stream: VaultStream, contentType: String) {
    self.stream = stream
    self.contentType = contentType
  }

  func resourceLoader(_ resourceLoader: AVAssetResourceLoader,
                      shouldWaitForLoadingOfRequestedResource request: AVAssetResourceLoadingRequest) -> Bool {
    guard stream.isOpen else { return false }
    if let info = request.contentInformationRequest {
      info.contentType = contentType
      info.contentLength = stream.length
      info.isByteRangeAccessSupported = true
      // Any part is there at once, so AVFoundation asks for small ranges and keeps no copy.
      info.isEntireLengthAvailableOnDemand = true
    }
    guard let data = request.dataRequest else {
      request.finishLoading()
      return true
    }
    let end = data.requestsAllDataToEndOfResource
      ? stream.length
      : min(stream.length, data.requestedOffset + Int64(data.requestedLength))
    serve(request, data, end)
    return true
  }

  /// One piece per turn on the queue, so a cancel or a request after a seek gets in between.
  private func serve(_ request: AVAssetResourceLoadingRequest, _ data: AVAssetResourceLoadingDataRequest, _ end: Int64) {
    queue.async { [weak self] in
      guard let self, !request.isCancelled, !request.isFinished else { return }
      let at = data.currentOffset
      guard at < end else {
        request.finishLoading()
        return
      }
      do {
        var piece = try self.stream.read(at: at, max: Int(min(end - at, 256 * 1024)))
        guard !piece.isEmpty else { throw VaultError.integrity("Video ended early") }
        data.respond(with: Data(piece))
        piece.wipe()
        self.serve(request, data, end)
      } catch {
        request.finishLoading(with: error)
      }
    }
  }
}
