"""Exercise an installed Iron Joker debug APK on a disposable Android emulator."""

import json
import subprocess
import time
from contextlib import closing, contextmanager
from urllib.request import ProxyHandler, build_opener
from urllib.parse import urlsplit

import websocket


PACKAGE = "io.github.valdrmarr.ironjoker.debug"
HTTP = build_opener(ProxyHandler({}))


def adb(*args):
    result = subprocess.run(["adb", *args], text=True, timeout=45, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT)
    if result.returncode:
        raise RuntimeError(f"adb {' '.join(args)}: {result.stdout.strip()}")
    return result.stdout.strip()


def wait(probe, description, timeout=45):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = probe()
        if value:
            return value
        time.sleep(0.25)
    raise TimeoutError(description)


def debug_socket():
    pids = adb("shell", "pidof " + PACKAGE + " || true").split()
    sockets = adb("shell", "cat", "/proc/net/unix").splitlines()
    for pid in pids:
        name = f"webview_devtools_remote_{pid}"
        if any(line.endswith("@" + name) for line in sockets):
            return name
    return None


@contextmanager
def launched_game():
    adb("shell", "am", "start", "-W", "-n", PACKAGE + "/io.github.valdrmarr.ironjoker.MainActivity")
    name = wait(debug_socket, "WebView debugging socket missing from the installed debug APK")
    port = adb("forward", "tcp:0", f"localabstract:{name}")

    def find_page():
        try:
            with HTTP.open(f"http://127.0.0.1:{port}/json/list", timeout=3) as response:
                pages = json.load(response)
        except OSError:
            return None
        return next((p["webSocketDebuggerUrl"] for p in pages if p.get("type") == "page"
                     and p.get("webSocketDebuggerUrl") and urlsplit(p["url"]).hostname == "localhost"), None)

    try:
        path = urlsplit(wait(find_page, "Capacitor local page missing")).path
        with closing(websocket.create_connection(f"ws://127.0.0.1:{port}{path}", timeout=15, suppress_origin=True)) as ws:
            sequence = 0

            def evaluate(expression):
                nonlocal sequence
                sequence += 1
                ws.send(json.dumps({"id": sequence, "method": "Runtime.evaluate", "params": {
                    "expression": expression, "returnByValue": True, "awaitPromise": True}}))
                while True:
                    reply = json.loads(ws.recv())
                    if reply.get("id") == sequence:
                        break
                if "error" in reply:
                    raise RuntimeError(reply["error"])
                result = reply["result"]
                if "exceptionDetails" in result:
                    raise RuntimeError(result["exceptionDetails"])
                return result["result"].get("value")

            wait(lambda: evaluate("document.body?.dataset.screen === 'lobby'"
                                  " && document.querySelectorAll('#lobby-deck > *').length === 3"
                                  " && window.Capacitor?.getPlatform() === 'android'"),
                 "Offline native lobby did not finish loading")
            yield evaluate
    finally:
        adb("forward", "--remove", f"tcp:{port}")


def main():
    if "1" not in (adb("shell", "getprop", "ro.kernel.qemu"), adb("shell", "getprop", "ro.boot.qemu")):
        raise RuntimeError("Run only on a disposable Android emulator")
    if adb("shell", "pm", "clear", PACKAGE) != "Success":
        raise RuntimeError("Install the debug APK before running the smoke test")
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    adb("shell", "wm", "dismiss-keyguard")
    adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
    adb("shell", "svc", "wifi", "disable")
    adb("shell", "svc", "data", "disable")
    wait(lambda: adb("shell", "settings", "get", "global", "airplane_mode_on") == "1", "Airplane mode failed")

    def mode(value):
        return (f"document.documentElement.dataset.motion === '{value}' && "
                f"Array.from(document.querySelectorAll('[data-motion-choice]'), c => c.value).join() === '{value},{value}'")

    with launched_game() as js:
        # navigator.onLine can retain a previous signal in a WebView. Confirm that
        # the hosted game itself is unreachable while its bundled copy is running.
        reachable = js("""fetch('https://valdrmarr.github.io/trick-table/?offline-test=' + Date.now(),
                            {mode:'no-cors', cache:'no-store', signal:AbortSignal.timeout(5000)})
                            .then(() => true, () => false)""")
        if reachable:
            raise RuntimeError("The hosted game is still reachable in airplane mode")
        wait(lambda: js(mode("full")), "Fresh install did not default to smooth motion")
        js("document.querySelector('#table-settings summary').click()")
        wait(lambda: js("document.querySelector('#table-settings[open]:not(.is-sliding)') !== null"), "Settings did not expand")
        js("""(() => {
            const select = document.querySelector('#table-settings [data-motion-choice]');
            select.value = 'reduced';
            select.dispatchEvent(new Event('change', {bubbles: true}));
        })()""")
        wait(lambda: js(mode("reduced")), "Motion controls did not switch together")
        js("document.querySelector('#table-settings summary').click()")
        wait(lambda: js("!document.querySelector('#table-settings').open"), "Settings did not collapse")
    adb("shell", "am", "force-stop", PACKAGE)

    with launched_game() as js:
        wait(lambda: js(mode("reduced")), "Motion preference was lost after process restart")
        js("document.querySelector('#start').click()")
        wait(lambda: js("document.body.dataset.screen === 'game' && !document.getElementById('game').hidden"
                        " && document.querySelectorAll('#hand .card').length > 0"
                        " && !!document.querySelector('#status').textContent.trim()"),
             "Offline game never dealt the player's first hand", timeout=100)
    adb("shell", "am", "force-stop", PACKAGE)

    with launched_game() as js:
        wait(lambda: js("!document.querySelector('#continue').hidden"), "Saved game missing after restart")
        js("document.querySelector('#continue').click()")
        wait(lambda: js("document.body.dataset.screen === 'game' && document.querySelector('#hand .card') !== null"),
             "Saved game did not resume")
    print("Android offline lobby, settings, process restart, first deal and resume passed.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print(adb("logcat", "-d", "-t", "150", "-s", "AndroidRuntime:E", "ActivityTaskManager:W",
                  "Capacitor:V", "Capacitor/Console:V", "chromium:W"), flush=True)
        raise
