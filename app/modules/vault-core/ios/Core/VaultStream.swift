import Foundation

/// A video opened for playing. Reads any range by decrypting only the 256 KiB pieces it touches,
/// in memory. Every piece is authenticated, so a changed or cut file fails instead of playing.
/// Safe to use from several threads; after [close] every read fails.
final class VaultStream {
  private let guardLock = NSLock()
  private var reader: ChunkedCipher.Reader?
  // The player reads forward in small steps, so the piece it is in is kept.
  private var cached: (index: Int, bytes: [UInt8])?
  private let chunkSize: Int
  let length: Int64

  init(_ reader: ChunkedCipher.Reader) {
    self.reader = reader
    chunkSize = reader.chunkSize
    length = reader.plaintextBytes
  }

  deinit { close() }

  var isOpen: Bool {
    guardLock.lock()
    defer { guardLock.unlock() }
    return reader != nil
  }

  /// Up to [max] bytes from [offset], at most to the end of one piece. Empty at the end.
  func read(at offset: Int64, max: Int) throws -> [UInt8] {
    guardLock.lock()
    defer { guardLock.unlock() }
    guard let reader else { throw VaultError.state("Playback was closed") }
    guard offset >= 0, offset < length, max > 0 else { return [] }
    let index = Int(offset / Int64(chunkSize))
    if cached?.index != index {
      cached?.bytes.wipe()
      cached = nil
      cached = (index, try reader.readChunk(index))
    }
    guard let piece = cached?.bytes else { return [] }
    let from = Int(offset % Int64(chunkSize))
    guard from < piece.count else { throw VaultError.integrity("Short piece") }
    return Array(piece[from..<min(piece.count, from + max)])
  }

  /// QuickTime (.mov) rather than MPEG-4, read from the file itself: the stored type of older
  /// imports may only be a guess.
  func isQuickTime() throws -> Bool {
    let head = try read(at: 0, max: 12)
    guard head.count == 12, Array(head[4..<8]) == Array("ftyp".utf8) else { return true }
    return Array(head[8..<12]) == Array("qt  ".utf8)
  }

  func close() {
    guardLock.lock()
    defer { guardLock.unlock() }
    reader?.wipe()
    reader = nil
    cached?.bytes.wipe()
    cached = nil
  }
}
