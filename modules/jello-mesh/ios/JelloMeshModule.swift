import ExpoModulesCore
import SwiftUI
import UIKit

public final class JelloMeshModule: Module {
  public func definition() -> ModuleDefinition {
    Name("JelloMesh")
    Function("isAvailable") { true }
    Function("supportsMaterial") { true }
    Function("supportsFriendMesh") { true }
    Function("supportsLightMesh") { true }
    View(JelloMeshView.self) {}
    View(JelloLightMeshView.self) {
      Prop("variant") { (view: JelloLightMeshView, variant: String) in
        view.setVariant(variant)
      }
    }
    View(JelloMaterialView.self) {}
    View(JelloFriendMeshView.self) {
      Prop("hue") { (view: JelloFriendMeshView, hue: Double) in
        view.setHue(hue)
      }
    }
  }
}

final class JelloMeshView: ExpoView {
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    installBackdrop(JelloGradient(), in: self)
  }
}

final class JelloLightMeshView: ExpoView {
  private var backdrop: UIView?
  private var variant = "pink"

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    backdrop = installBackdrop(JelloLightGradient(variant: variant), in: self)
  }

  func setVariant(_ variant: String) {
    let next = ["pink", "orange", "red"].contains(variant) ? variant : "pink"
    guard next != self.variant else { return }
    self.variant = next
    backdrop?.removeFromSuperview()
    backdrop = installBackdrop(JelloLightGradient(variant: next), in: self)
  }
}

final class JelloMaterialView: ExpoView {
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    installBackdrop(
      Rectangle()
        .fill(.ultraThinMaterial)
        .overlay { Color.primary.opacity(0.04) },
      in: self
    )
  }
}

final class JelloFriendMeshView: ExpoView {
  private var backdrop: UIView?
  private var hue: Double?

  func setHue(_ hue: Double) {
    guard hue.isFinite, self.hue != hue else { return }
    self.hue = hue
    backdrop?.removeFromSuperview()
    backdrop = installBackdrop(FriendGradient(hue: hue), in: self)
  }
}

@MainActor
@discardableResult
private func installBackdrop<Content: View>(_ content: Content, in container: UIView) -> UIView {
    let background = UIHostingConfiguration { content.ignoresSafeArea().accessibilityHidden(true) }
      .margins(.all, 0)
      .makeContentView()
    background.frame = container.bounds
    background.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    background.isUserInteractionEnabled = false
    background.accessibilityElementsHidden = true
    container.addSubview(background)
    return background
}

private struct FriendGradient: View {
  let hue: Double

  var body: some View {
    let shadow = Color(hue: hue, saturation: 0.48, brightness: 0.22)
    let midtone = Color(hue: (hue + 0.07).truncatingRemainder(dividingBy: 1), saturation: 0.44, brightness: 0.38)
    let glow = Color(hue: hue, saturation: 0.38, brightness: 0.61)
    Group {
      if #available(iOS 18.0, *) {
        MeshGradient(
          width: 3, height: 3,
          points: [[0, 0], [0.5, 0], [1, 0], [0, 0.55], [0.56, 0.42], [1, 0.63], [0, 1], [0.5, 1], [1, 1]],
          colors: [shadow, midtone, shadow, midtone, glow, midtone, shadow, midtone, shadow],
          background: shadow, smoothsColors: true
        )
      } else {
        LinearGradient(colors: [shadow, glow, midtone], startPoint: .topLeading, endPoint: .bottomTrailing)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

private struct JelloGradient: View {
  private static let ink = tone(11, 9, 8)
  private static let charcoal = tone(23, 21, 17)
  private static let olive = tone(37, 34, 25)
  private static let espresso = tone(32, 18, 12)
  private static let burgundy = tone(25, 9, 5)

  private static func tone(_ red: Double, _ green: Double, _ blue: Double) -> Color {
    Color(.sRGB, red: red / 255, green: green / 255, blue: blue / 255)
  }

  var body: some View {
    Group {
      if #available(iOS 18.0, *) {
        MeshGradient(
          width: 3, height: 3,
          points: [
            [0, 0], [0.5, 0], [1, 0],
            [0, 0.56], [0.53, 0.34], [1, 0.60],
            [0, 1], [0.36, 1], [1, 1]
          ],
          colors: [
            Self.ink, Self.charcoal, Self.ink,
            Self.espresso, Self.olive, Self.charcoal,
            Self.burgundy, Self.espresso, Self.ink
          ],
          background: Self.ink, smoothsColors: true
        )
      } else {
        LinearGradient(colors: [Self.charcoal, Self.ink, Self.espresso], startPoint: .top, endPoint: .bottomLeading)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .ignoresSafeArea()
    .accessibilityHidden(true)
  }
}

private struct JelloLightGradient: View {
  let variant: String

  private static func tone(_ red: Double, _ green: Double, _ blue: Double) -> Color {
    Color(.sRGB, red: red / 255, green: green / 255, blue: blue / 255)
  }

  private var palette: [Color] {
    let gray = Self.tone(70, 72, 78)
    let softGray = Self.tone(99, 97, 101)
    switch variant {
    case "orange":
      return [Self.tone(151, 76, 32), gray, Self.tone(102, 50, 29), softGray]
    case "red":
      return [Self.tone(137, 45, 43), gray, Self.tone(91, 30, 35), softGray]
    default:
      return [Self.tone(132, 61, 82), gray, Self.tone(91, 48, 62), softGray]
    }
  }

  var body: some View {
    let colors = palette
    Group {
      if #available(iOS 18.0, *) {
        MeshGradient(
          width: 3, height: 3,
          points: [
            [0, 0], [0.55, 0], [1, 0],
            [0, 0.42], [0.46, 0.52], [1, 0.36],
            [0, 1], [0.62, 1], [1, 1]
          ],
          colors: [
            colors[0], colors[1], colors[2],
            colors[1], colors[0], colors[3],
            colors[2], colors[3], colors[1]
          ],
          background: colors[1], smoothsColors: true
        )
      } else {
        LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .ignoresSafeArea()
    .accessibilityHidden(true)
  }
}
