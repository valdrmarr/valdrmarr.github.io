"""Shared Playwright setup, measurements and screenshot comparison."""
import json
from urllib.parse import urlsplit

from PIL import Image, ImageChops


def context(pw, browser, base, size, iphone):
    w, h = size
    profile = 'iPhone 11' if iphone else 'Pixel 5'
    preset = pw.devices[profile + (' landscape' if iphone and w > h else '')]
    viewport = dict(width=w, height=h)
    ctx = browser.new_context(
        viewport=viewport, screen=viewport, locale='ru-RU', has_touch=True, is_mobile=True,
        user_agent=preset['user_agent'], device_scale_factor=preset['device_scale_factor'],
        service_workers='block', reduced_motion='reduce',
    )
    origin = 'http://' + urlsplit(base).netloc + '/'
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
    ctx.route_web_socket('**/*', lambda ws: ws.close())
    return ctx


def new_page(ctx, errors):
    page = ctx.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda e: errors.append(str(e)))

    def check_asset(response):
        if response.status >= 400 and response.request.resource_type in ('script', 'stylesheet', 'image', 'font'):
            errors.append(f'HTTP {response.status} {urlsplit(response.url).path}')

    page.on('response', check_asset)
    return page


def settle(page):
    page.evaluate('() => QA.settle()')


def tap(page, selector):
    point = page.eval_on_selector(selector, 'e => QA.target(e)')
    if 'x' not in point:
        raise RuntimeError(f'No exposed point for {selector}')
    page.touchscreen.tap(point['x'], point['y'])


def measure(page, scene, size):
    data = page.evaluate('scene => QA.check(scene)', scene)
    if (data['width'], data['height']) != size:
        data['fail'].append('viewport mismatch')
    return data


def compare(actual, reference):
    with Image.open(reference) as a, Image.open(actual) as b:
        if a.size != b.size:
            return 1.0
        diff = ImageChops.difference(a.convert('RGB'), b.convert('RGB'))
        r, g, blue = diff.split()
        hist = ImageChops.lighter(r, ImageChops.lighter(g, blue)).histogram()
        return sum(hist[21:]) / sum(hist)


def save(page, path, data, reference=None):
    page.screenshot(path=path, scale='css', animations='disabled', caret='hide')
    if reference is not None:
        data['different'] = compare(path, reference)
        if data['different'] > .001:
            data['fail'].append('pixel diff >0.1%')


def finish(data, path, browser, errors):
    data['fail'].extend(errors)
    data.update(case=path.stem, engine=path.parent.name, version=browser.version)
    path.with_suffix('.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    if data['fail']:
        print(path.stem, data['fail'], flush=True)
    return int(bool(data['fail']))
