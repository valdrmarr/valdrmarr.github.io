import UIKit
import WebKit
import Capacitor

private enum Layout: String {
    case portrait, landscape, auto

    static let storageKey = "iron-joker.orientation.v1"

    var mask: UIInterfaceOrientationMask {
        switch self {
        case .portrait: return .portrait
        case .landscape: return .landscape
        case .auto: return .allButUpsideDown
        }
    }
}

@objc(TableOrientationPlugin)
final class TableOrientationPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TableOrientationPlugin"
    let jsName = "TableOrientation"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setOrientation", returnType: CAPPluginReturnPromise)
    ]

    @objc func setOrientation(_ call: CAPPluginCall) {
        guard let value = call.getString("orientation"), let layout = Layout(rawValue: value) else {
            call.reject("Неизвестный режим экрана.")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let controller = self?.bridge?.viewController as? GameController,
                  let page = controller.webView?.url,
                  page.scheme == "capacitor", page.host == "localhost", page.port == nil,
                  page.user == nil, page.password == nil else {
                call.reject("Игра ещё не готова.")
                return
            }
            controller.apply(layout)
            call.resolve(["orientation": value])
        }
    }
}

final class GameController: CAPBridgeViewController {
    private var mode = Layout(rawValue: UserDefaults.standard.string(forKey: Layout.storageKey) ?? "") ?? .auto

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { mode.mask }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(TableOrientationPlugin())
        statusBarStyle = .lightContent
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
        webView?.scrollView.bounces = false
        webView?.allowsBackForwardNavigationGestures = false
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if mode != .auto { rotate() }
        #if targetEnvironment(simulator) && TABLE_SMOKE
        runSimulatorChecks()
        #endif
    }

    fileprivate func apply(_ value: Layout) {
        mode = value
        UserDefaults.standard.set(value.rawValue, forKey: Layout.storageKey)
        rotate()
    }

    private func rotate() {
        setNeedsUpdateOfSupportedInterfaceOrientations()
        guard let scene = viewIfLoaded?.window?.windowScene else { return }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: mode.mask)) { error in
            // A resized window may reject geometry changes. Keep the saved choice
            // for the next presentation, and let CSS adapt to the actual bounds.
            NSLog("Iron Joker: orientation request declined: %@", error.localizedDescription)
        }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var switcherCover: UIView?

    // Hide the recovery key and players' cards from iOS app-switcher snapshots.
    // Keep the underlying web view and the game session alive.
    func sceneWillResignActive(_ scene: UIScene) {
        guard let window, switcherCover == nil else { return }
        let cover = UILabel(frame: window.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = UIColor(red: 0.06, green: 0.12, blue: 0.10, alpha: 1)
        cover.textColor = UIColor(red: 0.87, green: 0.75, blue: 0.49, alpha: 1)
        cover.text = "♠  Ирон Джокер"
        cover.font = .preferredFont(forTextStyle: .title2)
        cover.textAlignment = .center
        cover.isUserInteractionEnabled = false
        window.addSubview(cover)
        switcherCover = cover
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        switcherCover?.removeFromSuperview()
        switcherCover = nil
    }

    // Custom links can carry only a room code. Do not pass an arbitrary URL,
    // a token, a fragment or any additional parameters into the local game.
    static func room(_ url: URL) -> String? {
        guard let link = URLComponents(url: url, resolvingAgainstBaseURL: false),
              link.scheme == "ironjoker", link.host == "room",
              link.path.isEmpty || link.path == "/",
              link.user == nil, link.password == nil, link.port == nil,
              link.fragment == nil, let items = link.queryItems, items.count == 1,
              items[0].name == "room", let value = items[0].value,
              value.utf8.count == 9,
              value.range(of: "^[sSlLrR][A-Za-z0-9]{8}$", options: .regularExpression) != nil
        else { return nil }
        return value.uppercased()
    }

    private func open(_ contexts: Set<UIOpenURLContext>) {
        guard contexts.count == 1, let incoming = contexts.first?.url,
              let code = Self.room(incoming),
              let local = URL(string: "capacitor://localhost/?room=\(code)"),
              let controller = window?.rootViewController as? GameController else { return }
        controller.loadViewIfNeeded()
        if controller.webView?.url != local {
            controller.webView?.load(URLRequest(url: local))
        }
    }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let active = scene as? UIWindowScene else { return }
        let game = UIWindow(windowScene: active)
        game.rootViewController = GameController()
        window = game
        game.makeKeyAndVisible()
        open(connectionOptions.urlContexts)
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        open(contexts)
    }
}
