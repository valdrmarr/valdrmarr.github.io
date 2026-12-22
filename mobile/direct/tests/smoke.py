"""Offline smoke checks for the direct assets, using a simulated Android message port."""
import argparse
import json
from pathlib import Path
import shutil
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--www', type=Path, required=True)
parser.add_argument('--shots', type=Path, required=True)
parser.add_argument('--chromium', default=shutil.which('chromium'))
options = parser.parse_args()
root = options.www.resolve()
options.shots.mkdir(parents=True, exist_ok=True)
origin = 'https://iron-joker.youngcarp32.chatgpt.site'
shared = '/game/orientation.js' in (root / 'index.html').read_text()
results = []

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=options.chromium)
    try:
        for width, height in ((360, 800), (800, 360)):
            for mode in ('menu', 'bots', 'friends'):
                errors = []
                paths = set()
                missing = set()

                def serve(route):
                    url = urlsplit(route.request.url)
                    if url.hostname != urlsplit(origin).hostname or url.path.startswith('/api/'):
                        route.abort()
                        return
                    f = (root / url.path.lstrip('/')).resolve()
                    if f.is_dir():
                        f = f / 'index.html'
                    if f.is_relative_to(root) and f.is_file():
                        paths.add(url.path)
                        route.fulfill(path=f)
                    else:
                        missing.add(url.path)
                        route.abort()

                context = browser.new_context(**{**pw.devices['Pixel 5'],
                    'viewport': {'width': width, 'height': height},
                    'screen': {'width': width, 'height': height}, 'locale': 'ru-RU',
                    'service_workers': 'block'})
                context.route('**/*', serve)
                context.route_web_socket('**/*', lambda ws: ws.close())
                page = context.new_page()
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.goto(origin + ('/' if mode == 'menu' else '/game/?club=' + mode))
                page.evaluate('''() => {
                    const {port1, port2} = new MessageChannel();
                    window.port = port1;
                    window.sent = [];
                    port1.onmessage = event => window.sent.push(event.data);
                    window.postMessage('ij-android-port', location.origin, [port2]);
                    port1.postMessage('safe:24,0,12,0');
                }''')
                page.wait_for_function("() => sent[0] === 'orientation:auto' && document.documentElement.style.getPropertyValue('--top')")
                assert page.evaluate('window.Capacitor.isNativePlatform()')
                assert page.locator('script[data-relay]').get_attribute('data-relay') == 'same-origin'
                assert page.locator('script[data-tables]').get_attribute('data-tables') == 'https://iron-joker-playtest.vesternblack.workers.dev'
                if mode == 'menu':
                    page.locator('[data-a="go:settings"]').click(timeout=5000)
                    page.locator('[data-a="orient:1"]').click(timeout=5000)
                    page.wait_for_function("() => sent.includes('orientation:landscape')", timeout=4000)
                    page.wait_for_timeout(200)
                    assert page.evaluate('sent') == ['orientation:auto', 'orientation:landscape'], page.evaluate('sent')
                    assert page.evaluate("localStorage.getItem('iron-joker.orientation.v1')") == 'landscape'
                    if shared:
                        assert '/game/orientation.js' in paths
                        assert page.locator('.orientation-full:visible').count() == 0
                        assert page.evaluate("!!window.ClubScreen")
                else:
                    screen = 'game' if mode == 'bots' else 'room'
                    page.locator(f'body[data-screen="{screen}"]').wait_for(state='attached', timeout=10000)
                    assert page.locator('script[data-invite]').get_attribute('data-invite') == 'https://valdrmarr.github.io/iron-joker/game/'
                    assert {'/game/controls-fit.css', '/game/hand-fit.css', '/game/orientation.js'} <= paths
                    if mode == 'bots':
                        page.wait_for_function('() => document.querySelector("#game").dataset.phase')
                page.evaluate('document.fonts.ready')
                page.screenshot(path=options.shots / f'{mode}-{width}x{height}.png', scale='css')
                assert not missing, sorted(missing)
                assert not errors, errors
                result = dict(mode=mode, viewport=[width,height], assets=len(paths), events=page.evaluate('sent'), errors=errors)
                results.append(result)
                print(result, flush=True)
                context.close()
    finally:
        browser.close()
(options.shots / 'smoke.json').write_text(json.dumps(results, indent=2))
