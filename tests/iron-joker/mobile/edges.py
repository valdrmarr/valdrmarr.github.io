"""Reflow a live Chromium table at each of the 73 additional viewport sizes."""
import argparse
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright

from browser import context, finish, measure, new_page, save, settle, tap
from local import HERE, start
from matrix import EDGES, EDGE_SCENES


def run_scene(page, base, scene, folder, browser, errors, reference, sizes):
    page.goto(base + scene)
    settle(page)
    if scene == 'joker':
        page.locator('#hand .joker.available').tap()
        page.wait_for_selector('#actions .undo')
        settle(page)

    failed = 0
    for w, h in sizes:
        path = folder / f'{scene}-{w}x{h}.png'
        data = dict(scene=scene, width=w, height=h, fail=[], warn=[])
        try:
            page.set_viewport_size(dict(width=w, height=h))
            settle(page)
            if scene == 'own':
                tap(page, '[data-seat="0"] .portrait-action')
                page.wait_for_selector('#reactions-menu:not([hidden])')
                page.wait_for_timeout(400)
                settle(page)
            data = measure(page, scene, (w, h))
            save(page, path, data, reference / path.name if reference else None)
        except Exception as exc:
            data['fail'].append(str(exc))
            if not page.is_closed():
                page.screenshot(path=path.with_name(path.stem + '-error.png'), scale='css')
        failed += finish(data, path, browser, errors)
        errors.clear()
    return failed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scenes', nargs='+', choices=EDGE_SCENES, default=EDGE_SCENES)
    parser.add_argument('--out', type=Path, default=HERE / 'results' / 'edges')
    parser.add_argument('--compare', type=Path)
    args = parser.parse_args()
    if args.compare and args.compare.resolve() == args.out.resolve():
        parser.error('Reference and output must be separate directories')
    folder = args.out / 'chromium'
    folder.mkdir(parents=True, exist_ok=True)
    reference = args.compare / 'chromium' if args.compare else None
    failed = 0
    server, base = start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
            for scene in args.scenes:
                # Reusing a tab also reuses SVG animation clocks. Isolate emoji
                # captures while still exercising a live resize before opening.
                groups = [(size,) for size in EDGES] if scene == 'own' else [EDGES]
                bad = 0
                for sizes in groups:
                    ctx = context(pw, browser, base, EDGES[0], False)
                    errors = []
                    page = new_page(ctx, errors)
                    bad += run_scene(page, base, scene, folder, browser, errors, reference, sizes)
                    ctx.close()
                print(scene, len(EDGES), 'checked', bad, 'failed', flush=True)
                failed += bad
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    total = len(EDGES) * len(args.scenes)
    print(f'{total - failed}/{total} passed')
    return int(bool(failed))


if __name__ == '__main__':
    sys.exit(main())
