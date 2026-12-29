import Foundation

/// When a photo or video was taken, from what the camera wrote into the file. Anything missing,
/// malformed or impossible gives nil and the import time is used instead.
enum CaptureDate {
  // 1971-01-01. Unset clocks show up as 1904 (MP4) or 1970.
  private static let earliestMs: Int64 = 31_536_000_000
  private static let dayMs: Int64 = 86_400_000

  /// [dateTime] is EXIF text, "2024:05:01 12:34:56"; [offset] is "+09:00" when the camera wrote
  /// one. Without it the time is taken as this phone's own time zone.
  static func fromExif(_ dateTime: String?, offset: String?, nowMs: Int64, zone: TimeZone = .current) -> Int64? {
    guard let text = dateTime?.trimmingCharacters(in: CharacterSet(charactersIn: " \0")), text.utf8.count >= 19 else { return nil }
    let p = Array(text.utf8.prefix(19))
    func number(_ from: Int, _ count: Int) -> Int? {
      var n = 0
      for c in p[from..<(from + count)] {
        guard c >= 0x30, c <= 0x39 else { return nil }
        n = n * 10 + Int(c - 0x30)
      }
      return n
    }
    guard let y = number(0, 4), let mo = number(5, 2), let d = number(8, 2),
          let h = number(11, 2), let mi = number(14, 2), let s = number(17, 2),
          (1...12).contains(mo), (1...31).contains(d), h < 24, mi < 60, s <= 60 else { return nil }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = offset.flatMap(parseOffset) ?? zone
    let parts = DateComponents(year: y, month: mo, day: d, hour: h, minute: mi, second: s)
    guard let date = calendar.date(from: parts), calendar.component(.day, from: date) == d || s == 60 else { return nil }
    return plausible(Int64(date.timeIntervalSince1970 * 1000), nowMs: nowMs)
  }

  /// [ms] if a camera could have written it: not before 1971, not in the future (a day of slack
  /// for time zones).
  static func plausible(_ ms: Int64, nowMs: Int64) -> Int64? {
    ms >= earliestMs && ms <= nowMs + dayMs ? ms : nil
  }

  private static func parseOffset(_ text: String) -> TimeZone? {
    let c = Array(text.trimmingCharacters(in: CharacterSet(charactersIn: " \0")).utf8)
    guard c.count == 6, c[0] == 0x2B || c[0] == 0x2D, c[3] == 0x3A else { return nil }
    let digits = [c[1], c[2], c[4], c[5]].map { Int($0) - 0x30 }
    guard digits.allSatisfy({ (0...9).contains($0) }) else { return nil }
    let minutes = (digits[0] * 10 + digits[1]) * 60 + digits[2] * 10 + digits[3]
    guard minutes <= 14 * 60 else { return nil }
    return TimeZone(secondsFromGMT: (c[0] == 0x2D ? -minutes : minutes) * 60)
  }
}
