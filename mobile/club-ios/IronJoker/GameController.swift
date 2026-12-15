import UIKit
import WebKit
import SafariServices

private final class GameBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: GameController?

    @MainActor
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame,
              let source = message.frameInfo.request.url, Club.playable(source),
              let owner = owner, message.webView === owner.web,
              let command = message.body as? [String: String] else {
            replyHandler(nil, "Запрос отклонён")
            return
        }
        owner.perform(command, reply: replyHandler)
    }
}

final class GameController: UIViewController, WKNavigationDelegate {
    private let api = ClubAPI()
    private let firstRoom: String?
    private var allowed: UIInterfaceOrientationMask = .allButUpsideDown
    private var lastImpact = Date.distantPast
    fileprivate private(set) var web: WKWebView!

    init(room: String?) {
        firstRoom = room
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("Use init(room:)") }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { allowed }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "LaunchBackground") ?? .black
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.setURLSchemeHandler(LocalAssets(), forURLScheme: Club.scheme)
        let bridge = GameBridge()
        bridge.owner = self
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "club")
        guard let file = Bundle.main.url(forResource: "Native", withExtension: "js"),
              let source = try? String(contentsOf: file, encoding: .utf8) else {
            let label = UILabel()
            label.text = "Не удалось открыть игру. Проверьте комплект приложения."
            label.textColor = .white
            label.numberOfLines = 0
            label.textAlignment = .center
            label.frame = view.bounds.insetBy(dx: 20, dy: 20)
            label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(label)
            return
        }
        config.userContentController.addUserScript(WKUserScript(
            source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: view.bounds, configuration: config)
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(web)
        let swipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edge(_:)))
        swipe.edges = .left
        web.addGestureRecognizer(swipe)
        web.scrollView.panGestureRecognizer.require(toFail: swipe)
        load(room: firstRoom)
    }

    private func load(room: String?) {
        var url = Club.home
        if let room = room, let valid = Club.code(room) {
            url = url.appendingPathComponent("game", isDirectory: true)
            url.append(queryItems: [URLQueryItem(name: "room", value: valid)])
        }
        web.load(URLRequest(url: url))
    }

    func offer(room: String) {
        guard web != nil, presentedViewController == nil, let code = Club.code(room) else { return }
        let box = UIAlertController(title: "За стол \(code)?",
            message: "Текущий экран закроется. В сетевой партии время хода продолжит идти.",
            preferredStyle: .alert)
        box.addAction(UIAlertAction(title: "Остаться", style: .cancel))
        box.addAction(UIAlertAction(title: "Открыть", style: .default) { [weak self] _ in
            self?.load(room: code)
        })
        present(box, animated: true)
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        updateInsets()
    }

    private func updateInsets() {
        let i = view.safeAreaInsets
        web?.evaluateJavaScript("window.clubInsets?.(\(i.top),\(i.right),\(i.bottom),\(i.left))")
    }

    @objc private func edge(_ recognizer: UIScreenEdgePanGestureRecognizer) {
        guard recognizer.state == .ended, recognizer.translation(in: view).x >= 48 else { return }
        back()
    }

    @objc private func back() {
        web?.evaluateJavaScript("window.clubBack?.()")
    }

    override func accessibilityPerformEscape() -> Bool { back(); return true }

    override var keyCommands: [UIKeyCommand]? {
        [UIKeyCommand(input: "[", modifierFlags: .command, action: #selector(back))]
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        updateInsets()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // Reopening the menu protects an existing save and avoids replaying room operations.
        load(room: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.request.httpMethod == "GET" else {
            decisionHandler(.cancel)
            return
        }
        if action.targetFrame?.isMainFrame == true && Club.playable(url) {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        guard action.sourceFrame.isMainFrame, action.navigationType == .linkActivated,
              presentedViewController == nil else { return }
        if let page = Club.informationPage(url) {
            present(SFSafariViewController(url: page), animated: true)
        } else if ["https://valdrmarr.github.io/iron-joker/?v=0.6.4",
                   "https://github.com/valdrmarr/valdrmarr.github.io/issues"].contains(url.absoluteString) {
            UIApplication.shared.open(url)
        } else if url.pathExtension == "txt", let file = LocalAssets.file(url),
                  let text = try? String(contentsOf: file, encoding: .utf8) {
            let page = UIViewController()
            page.title = file.lastPathComponent
            let body = UITextView()
            body.isEditable = false
            body.text = text
            body.font = .preferredFont(forTextStyle: .body)
            body.adjustsFontForContentSizeCategory = true
            body.textContainerInset = UIEdgeInsets(top: 16, left: 14, bottom: 24, right: 14)
            page.view = body
            page.navigationItem.rightBarButtonItem = UIBarButtonItem(
                barButtonSystemItem: .done, target: self, action: #selector(closeSheet))
            present(UINavigationController(rootViewController: page), animated: true)
        }
    }

    @objc private func closeSheet() { dismiss(animated: true) }

    private func share(_ items: [Any]) -> Bool {
        guard presentedViewController == nil else { return false }
        let activity = UIActivityViewController(activityItems: items, applicationActivities: nil)
        activity.excludedActivityTypes = [.saveToCameraRoll]
        if let popover = activity.popoverPresentationController {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        present(activity, animated: true)
        return true
    }

    fileprivate func perform(_ command: [String: String], reply: @escaping (Any?, String?) -> Void) {
        switch command["action"] {
        case "post":
            let path = command["path"] ?? ""
            let body = command["body"] ?? ""
            let authorization = command["authorization"] ?? ""
            Task { @MainActor [api] in
                do {
                    let result = try await api.post(path: path, payload: body, authorization: authorization)
                    reply(["status": result.status, "text": result.text], nil)
                } catch {
                    reply(nil, "Не удалось связаться с сервером игры.")
                }
            }
        case "share":
            guard let code = Club.code(command["code"] ?? ""),
                  let url = URL(string: Club.origin + "/game/?room=" + code) else {
                reply(nil, "Проверьте код стола.")
                return
            }
            reply(share(["Ирон Джокер · Стол " + code, url]), nil)
        case "score":
            guard let payload = command["png"], payload.utf8.count <= 12_000_000,
                  let bytes = Data(base64Encoded: payload),
                  bytes.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]),
                  let image = UIImage(data: bytes), image.size.width <= 6000, image.size.height <= 9000 else {
                reply(nil, "Не удалось открыть изображение.")
                return
            }
            reply(share([image]), nil)
        case "impact":
            if Date().timeIntervalSince(lastImpact) >= 0.12 {
                lastImpact = Date()
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            }
            reply(true, nil)
        case "orientation":
            switch command["mode"] {
            case "auto": allowed = .allButUpsideDown
            case "portrait": allowed = .portrait
            case "landscape": allowed = .landscape
            default: reply(nil, "Проверьте ориентацию экрана."); return
            }
            setNeedsUpdateOfSupportedInterfaceOrientations()
            view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: allowed))
            reply(true, nil)
        default:
            reply(nil, "Неизвестная команда.")
        }
    }
}
