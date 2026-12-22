"""Run python test_mobile.py. Optional --compare takes the first capture directory."""
import argparse
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

from browser import context, finish, measure, new_page, save, settle, tap
from local import HERE, start
from matrix import PROFILES, SCENES


def interact(page, scene, data, sizes, path):
    def press(selector):
        tap(page, selector)
        data['taps'].append(selector)

    def close_menu():
        press('.rx-close')
        settle(page)
        if page.locator('#rules').is_visible() or page.locator('#reactions-menu').is_visible():
            page.screenshot(path=path.with_name(path.stem + '-after.png'), scale='css')
            raise RuntimeError('wrong dialog after close')
        if not page.locator('#rules-open').is_visible():
            raise RuntimeError('game menu did not return after reactions')

    if scene in ('last', 'response'):
        before = page.locator('#hand .card').count()
        press('#hand .available')
        page.wait_for_function('n => document.querySelectorAll("#hand .card").length === n - 1', arg=before)
    elif scene in ('own', 'replies'):
        close_menu()
    elif scene == 'premium':
        for n in (1, 2, 3):
            avatar = f'[data-seat="{n}"] .portrait-action'
            press(avatar)
            page.wait_for_selector(avatar + '[aria-expanded=true]')
            settle(page)
            name = page.locator(f'[data-seat="{n}"] .plaque strong').inner_text()
            if page.locator('#rx-title').inner_text() != 'Реплики для ' + name:
                data['fail'].append('wrong title for seat ' + str(n))
            ids = page.locator('#reactions-menu [data-reaction]').evaluate_all(
                'els => els.map(e => e.dataset.reaction)')
            if len(ids) != 6 or not all(i.endswith(f'-{n}') for i in ids):
                data['fail'].append('wrong reaction target')
            close_menu()
    elif scene == 'lead':
        press('#rules-open')
        page.wait_for_selector('#rules[open]')
        press('#rules [data-close]')
        page.wait_for_selector('#rules:not([open])', state='attached')
        for w, h in sizes:
            page.set_viewport_size(dict(width=w, height=h))
            settle(page)
            check = measure(page, 'lead', (w, h))
            data.setdefault('rotations', []).append({k: check[k] for k in ('width', 'height', 'fail')})
            data['fail'].extend(f'rotation {w}x{h} {f}' for f in check['fail'])
            save(page, path.with_name(f'{path.stem}-rotate-{w}x{h}.png'), data)
    else:
        sel, expected = {
            'bid': ('[data-bid="1"]', '#game[data-phase="play"]'),
            'joker': ('#actions .undo', '#hand .joker.available'),
            'sheet': ('#sheet [data-close]', '#sheet:not([open])'),
            'trick': ('#last-dialog [data-close]', '#last-dialog:not([open])'),
        }[scene]
        press(sel)
        page.wait_for_selector(expected, state='attached')


def run_case(ctx, browser, base, scene, size, flipped, path, reference):
    errors = []
    page = new_page(ctx, errors)
    data = dict(scene=scene, width=size[0], height=size[1], fail=[], warn=[])
    try:
        page.goto(base + scene, wait_until='load')
        settle(page)
        selector = page.evaluate('s => QA.open[s]', scene)
        if selector:
            tap(page, selector)
            # Ignore the OS tap flash, but keep the actual pixels of the dialog and table.
            page.wait_for_timeout(400)
            settle(page)
        data = measure(page, scene, size)
        data['taps'] = [selector] if selector else []
        save(page, path, data, reference)
        interact(page, scene, data, [flipped, size], path)
    except Exception as exc:
        data['fail'].append(str(exc))
        if not page.is_closed():
            page.screenshot(path=path.with_name(path.stem + '-error.png'), scale='css')
    finally:
        page.close()
    return finish(data, path, browser, errors)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profiles', nargs='+', choices=PROFILES, default=list(PROFILES))
    parser.add_argument('--out', type=Path, default=HERE / 'results' / 'main')
    parser.add_argument('--compare', type=Path)
    args = parser.parse_args()
    if args.compare and args.compare.resolve() == args.out.resolve():
        parser.error('Reference and output must be separate directories')
    count = failed = 0
    server, base = start()
    try:
        with sync_playwright() as pw:
            browsers = {}
            for profile in args.profiles:
                iphone = profile in ('iphone11', 'safari11')
                engine = 'webkit' if iphone else 'chromium'
                if engine not in browsers:
                    browsers[engine] = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper() + '_PATH'))
                browser = browsers[engine]
                folder = args.out / engine
                folder.mkdir(parents=True, exist_ok=True)
                for i, size in enumerate(PROFILES[profile]):
                    ctx = context(pw, browser, base, size, iphone)
                    for scene in SCENES:
                        name = f'{profile}-{"pl"[i]}-{scene}'
                        if os.getenv('FILTER', '') not in name:
                            continue
                        ref = args.compare / engine / (name + '.png') if args.compare else None
                        failed += run_case(ctx, browser, base, scene, size, PROFILES[profile][1-i],
                                           folder / (name + '.png'), ref)
                        count += 1
                    ctx.close()
                    print(profile, size, count, 'checked', failed, 'failed', flush=True)
            for browser in browsers.values():
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
    if not count:
        parser.error('No cases matched FILTER')
    print(f'{count-failed}/{count} passed')
    return int(bool(failed))


if __name__ == '__main__':
    sys.exit(main())
