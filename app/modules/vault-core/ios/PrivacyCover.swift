import UIKit

/// Hides an open vault the moment the app stops being in front (app switcher, Control Center,
/// a call) without locking it, and shows it again when the app is back. Opaque and without a
/// fade, on top of everything in every window, so the app switcher picture never shows a photo.
/// The lock itself still happens when the app really leaves the screen (App.tsx).
final class PrivacyCover {
  private var covers: [UIView] = []
  private var observers: [NSObjectProtocol] = []
  private let isNeeded: () -> Bool

  init(isNeeded: @escaping () -> Bool) {
    self.isNeeded = isNeeded
    let center = NotificationCenter.default
    // queue nil: runs inside the notification, before iOS takes the picture.
    observers = [
      center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.show() },
      center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.hide() },
    ]
  }

  deinit { observers.forEach { NotificationCenter.default.removeObserver($0) } }

  private func show() {
    guard covers.isEmpty, isNeeded() else { return }
    for scene in UIApplication.shared.connectedScenes {
      guard let windows = (scene as? UIWindowScene)?.windows else { continue }
      for window in windows where !window.isHidden {
        let cover = UIView(frame: window.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = UIColor(red: 0x0B / 255, green: 0x0D / 255, blue: 0x12 / 255, alpha: 1)
        window.addSubview(cover)
        covers.append(cover)
      }
    }
  }

  private func hide() {
    covers.forEach { $0.removeFromSuperview() }
    covers = []
  }
}
