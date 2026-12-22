"""Full-motion Playwright regressions. Run python touch.py chromium or webkit."""
import argparse
import json
import os
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from local import HERE, start

# All short windows where the game menu stole a tap, plus the 640x360 edge case.
SHORT = [(568, 260), (568, 320), (568, 335), (580, 320), (600, 320),
         (620, 345), (640, 320), (640, 335), (667, 320), (640, 360)]
REPEAT = [(568, 320), (640, 360), (320, 568), (768, 1024), (414, 896)]
COLD = [(768, 1024, 'lead'), (761, 1024, 'response'), (320, 480, 'response'),
        (320, 480, 'joker'), (540, 720, 'joker'), (834, 1194, 'joker'),
        (1366, 1024, 'premium'), (320, 510, 'premium')]
PLAYER = "JSON.parse(localStorage.getItem('ij-club-070:guest:trick-table.match.v1')).players[0]"


def check(ok, message):
    if not ok:
        raise AssertionError(message)


def ready(page):
    page.evaluate('() => QA.settle()')
    # A WebKit element can have a box while still transparent during rx-in.
    page.wait_for_function("""() => [...document.querySelectorAll(
        '#decision:not([hidden]), #reactions-menu:not([hidden]), .premium-crown:not([hidden]), dialog[open]'
    )].every(e => +getComputedStyle(e).opacity >= .99 &&
        e.getAnimations().every(a => a.playState !== 'running'))""")


def load(page, base, scene):
    page.goto(base + scene + '&motion=full')
    ready(page)
    check(page.evaluate("document.documentElement.dataset.motion === 'full'"), 'motion disabled')
    page.evaluate("""() => {
        window.buttons = [];
        addEventListener('click', event => {
            const b = event.target.closest('button');
            buttons.push(b && (b.id || b.className));
        }, true);
    }""")


def tap(page, selector, *, edge=False, count=1):
    point = page.eval_on_selector(selector, """(element, edge) => {
        const pos = QA.target(element);
        const box = element.getBoundingClientRect();
        if (edge) pos.y = Math.floor(box.top + .12 * box.height);
        return pos;
    }""", edge)
    # Keep both taps at the same physical point, even when the first tap moves the UI.
    for _ in range(count):
        page.touchscreen.tap(point['x'], point['y'])
    return point


def capture(page, path, suffix=''):
    page.screenshot(path=path.with_name(path.stem + suffix + '.png'), scale='css')


def reactions(page, seat):
    tap(page, f'[data-seat="{seat}"] .portrait-action')
    page.wait_for_selector('#reactions-menu:not([hidden])')
    ready(page)
    title = page.locator('#rx-title').inner_text()
    name = page.locator(f'[data-seat="{seat}"] .plaque strong').inner_text()
    check(title == (f'Реплики для {name}' if seat else 'За столом'), f'wrong title {title}')
    ids = page.locator('#reactions-menu [data-reaction]').evaluate_all(
        'els => els.map(e => e.dataset.reaction)')
    check(len(ids) == (6 if seat else 20), 'missing reactions')
    if seat:
        check(all(i.endswith(f'-{seat}') for i in ids), 'wrong reaction recipient')
    return title


def close(page, edge=False):
    pos = tap(page, '.rx-close', edge=edge)
    page.evaluate('() => QA.settle()')
    outcome = page.evaluate("""() => ({receiver: buttons.at(-1),
        menu: document.querySelector('#rules').open,
        reactions: !document.querySelector('#reactions-menu').hidden})""")
    success = outcome['receiver'] == 'rx-close' and not outcome['menu'] and not outcome['reactions']
    return dict(pos, **outcome, edge=edge, ok=success)


def repeated_close(page, path, result):
    result['closes'] = []
    for i in range(6):
        reactions(page, 0)
        if i == 0:
            capture(page, path)
            audit(page, 'own', result)
        attempt = close(page, edge=(i == 5))
        result['closes'].append(attempt)
        if not attempt['ok']:
            result['fail'].append(f'close {i + 1} intercepted or ineffective')
            if i in (0, 5):
                capture(page, path, f'-after-{i + 1}')
            if attempt['menu']:
                ready(page)
                tap(page, '#rules [data-close]')
                page.wait_for_selector('#rules:not([open])', state='attached')
            if attempt['reactions']:
                break

    # Hiding the competing header while reactions are open must be reversible.
    tap(page, '#rules-open')
    page.wait_for_selector('#rules[open]')
    ready(page)
    tap(page, '#rules [data-close]')
    page.wait_for_selector('#rules:not([open])', state='attached')
    result['menuRestored'] = True


def premium(page, path, result):
    for seat in (1, 2, 3):
        reactions(page, seat)
        check(close(page)['ok'], f'failed to close reactions for seat {seat}')
    name = page.locator('[data-seat="2"] .plaque strong').inner_text()
    tap(page, '[data-seat="2"] .premium-crown')
    bubble = page.locator('[data-emote="premium-2"]')
    result['premium'] = bubble.text_content()
    check(result['premium'] == f'{name} идёт на премию!', 'wrong premium reaction')
    check(page.locator('#reactions-menu').is_hidden(), 'crown opened reactions')
    capture(page, path, '-crown')


def rotate(page, path, result, pauses):
    result['flips'] = []
    w, h = result['width'], result['height']
    for pause in pauses:
        for x, y in [(h, w), (w, h)] * 2:
            page.set_viewport_size(dict(width=x, height=y))
            ready(page)
            if pause:
                page.wait_for_timeout(pause)
            check(page.evaluate('[innerWidth, innerHeight]') == [x, y], 'resize mismatch')
            title = reactions(page, 1)
            if len(result['flips']) < 2:
                capture(page, path, f'-rotated-{x}x{y}')
            outcome = close(page)
            result['flips'].append(dict(width=x, height=y, pause=pause, title=title, **outcome))
            check(outcome['ok'], f'failed to close after resize to {x}x{y}')


def play(page, result, scene, count):
    before = page.evaluate(PLAYER)
    bid = scene == 'bid'
    selector = '[data-bid="1"]' if bid else '#hand .available'
    expected = 1 if bid else page.eval_on_selector(selector, 'e => e.dataset.cardId')
    check(len(before['hand']) == 9 and (not bid or before['bid'] is None), 'bad fixture')
    pos = tap(page, selector, count=count)
    page.wait_for_function(f"() => ({PLAYER})." + ('bid !== null' if bid else 'hand.length === 8'))
    # Observe the second dispatch too, including a delayed mobile click.
    page.wait_for_timeout(900)
    after = page.evaluate(PLAYER)
    wanted = sorted(c['id'] for c in before['hand'] if bid or c['id'] != expected)
    actual = sorted(c['id'] for c in after['hand'])
    result[scene] = dict(pos, taps=count, expected=expected, hand=actual, order=after['bid'])
    check(actual == wanted and after['bid'] == (1 if bid else before['bid']), f'wrong {scene} result')


def audit(page, scene, result):
    details = page.evaluate('scene => QA.check(scene)', scene)
    result['audit'] = details
    result['fail'].extend(details['fail'])


def run(page, base, path, result):
    scene = result['scene']
    load(page, base, 'premium' if scene in ('own', 'rotation') else scene)
    if scene == 'rotation':
        rotate(page, path, result, [0, 500])
        return
    if scene == 'own':
        repeated_close(page, path, result)
        if (result['width'], result['height']) in REPEAT:
            premium(page, path, result)
            rotate(page, path, result, [0])
            for action in ('bid', 'response'):
                load(page, base, action)
                capture(page, path, '-' + action)
                play(page, result, action, 2)
        return
    if scene == 'joker':
        tap(page, '#hand .joker.available')
        page.wait_for_selector('#actions .undo')
        ready(page)
    capture(page, path)
    audit(page, scene, result)
    if scene == 'response':
        play(page, result, scene, 1)
    elif scene == 'joker':
        tap(page, '#actions .undo')
        page.wait_for_selector('#actions .undo', state='hidden')
        page.wait_for_selector('#hand .joker.available')
    elif scene == 'premium':
        premium(page, path, result)
    elif scene == 'lead':
        tap(page, '#rules-open')
        page.wait_for_selector('#rules[open]')
        ready(page)
        tap(page, '#rules [data-close]')
        page.wait_for_selector('#rules:not([open])', state='attached')
        w, h = result['width'], result['height']
        for x, y in [(h, w), (w, h)]:
            page.set_viewport_size(dict(width=x, height=y))
            ready(page)
            details = page.evaluate("() => QA.check('lead')")
            result.setdefault('rotations', []).append(dict(width=x, height=y, fail=details['fail']))
            result['fail'].extend(details['fail'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('engine', choices=['chromium', 'webkit'])
    engine = parser.parse_args().engine
    out = HERE / 'results' / 'touch' / engine
    out.mkdir(parents=True, exist_ok=True)
    cases = ([(414, 896, 'own'), (414, 896, 'rotation')] if engine == 'webkit' else
             [(w, h, 'own') for w, h in SHORT + [(320, 568), (768, 1024)]] + COLD)
    server, base = start()
    host = urlsplit(base).netloc
    failed = 0
    try:
        with sync_playwright() as pw:
            browser = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper() + '_PATH'))
            device = pw.devices['iPhone 11' if engine == 'webkit' else 'Pixel 5']
            for w, h, scene in cases:
                path = out / f'{scene}-{w}x{h}.json'
                result = dict(width=w, height=h, engine=engine, scene=scene, fail=[])
                size = dict(width=w, height=h)
                ctx = browser.new_context(viewport=size, screen=size, locale='ru-RU', has_touch=True,
                                          is_mobile=True, service_workers='block', user_agent=device['user_agent'],
                                          device_scale_factor=device['device_scale_factor'])
                ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://{host}/') else r.abort())
                ctx.route_web_socket('**/*', lambda ws: ws.close())
                page = ctx.new_page()
                page.set_default_timeout(12000)
                page.on('pageerror', lambda error: result['fail'].append(str(error)))
                try:
                    run(page, base, path, result)
                except Exception as error:
                    result['fail'].append(str(error))
                    if not page.is_closed():
                        capture(page, path, '-error')
                finally:
                    ctx.close()
                result['ok'] = not result['fail']
                failed += int(not result['ok'])
                path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
                print(path.stem, result['fail'] or 'PASS', flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print(f'{len(cases) - failed}/{len(cases)} passed')
    return int(bool(failed))


if __name__ == '__main__':
    sys.exit(main())
