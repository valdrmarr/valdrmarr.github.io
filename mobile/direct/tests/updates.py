"""Test the update affordance with local assets and simulated Android notifications."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
import argparse, os

parser = argparse.ArgumentParser()
parser.add_argument('www', type=Path)
parser.add_argument('shots', type=Path)
args = parser.parse_args()
root = args.www.resolve()
args.shots.mkdir(parents=True, exist_ok=True)
base = 'https://iron-joker.youngcarp32.chatgpt.site'
link = 'https://github.com/valdrmarr/valdrmarr.github.io/releases/download/android-latest/Iron-Joker.apk'
errors = []
urls = []
def respond(route):
    url = urlsplit(route.request.url)
    if route.request.url == link:
        urls.append(link)
        route.fulfill(status=204)
        return
    if url.hostname != urlsplit(base).hostname or url.path.startswith('/api/'):
        route.abort()
        return
    file = (root / url.path.lstrip('/')).resolve()
    if file.is_dir():
        file = file / 'index.html'
    if file.is_relative_to(root) and file.is_file():
        route.fulfill(path=file)
    else:
        errors.append(url.path)
        route.abort()

def push(page, value):
    page.evaluate('(data) => window.dispatchEvent(new MessageEvent("message",{data}))', value)

def geometry(node):
    return node.evaluate("""node=>{
      const r=node.getBoundingClientRect();
      const points=[[.5,.5],[.05,.5],[.95,.5],[.5,.05],[.5,.95]];
      const clear=points.every(([u,v])=>node.contains(document.elementFromPoint(r.left+r.width*u,r.top+r.height*v)));
      const overlap=Array.from(document.querySelectorAll('.homeTools button,.homeProfile,.startButtons button'))
        .filter(el=>{const s=el.getBoundingClientRect();return Math.min(s.right,r.right)>Math.max(s.left,r.left)+.5 && Math.min(s.bottom,r.bottom)>Math.max(s.top,r.top)+.5});
      return {clear, height:r.height, width:r.width, overlap:overlap.map(el=>el.className)}
    }""")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    context = browser.new_context(**{**pw.devices['Pixel 5'], 'locale':'ru-RU','service_workers':'block','reduced_motion':'reduce'})
    context.route('**/*', respond)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on('pageerror', lambda e:errors.append(str(e)))
    page.goto(base+'/')
    badge = page.locator('#ij-download')
    for data in ['ij-direct:7010:7009:0.7.9', 'ij-direct:7010:7010:0.7.10', 'ij-direct:7010:7011:xx', 'ij-direct:7010:7011:0.7.11\\n', 'ij-direct:7010:7011:https://example.org','ij-direct:7009:7011:0.7.11']:
        push(page, data)
        assert badge.count()==0, data
    push(page,'ij-direct:7010:7011:0.7.11')
    assert badge.get_attribute('href')==link
    checks = 0
    for theme in ['club','fan','flight','trick']:
        page.evaluate("""theme=>localStorage.setItem('iron-joker.club-settings',JSON.stringify({theme}))""",theme)
        page.reload()
        page.wait_for_selector('.lobby.'+theme)
        for w,h in [(320,568),(360,800),(412,915),(800,360),(568,280),(960,432)]:
            page.set_viewport_size(dict(width=w,height=h))
            page.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))")
            g=geometry(badge)
            assert g['height']>=44 and g['width']>=44 and g['clear'] and not g['overlap'],(theme,w,h,g)
            if w in (360,800):
                page.screenshot(path=args.shots/f'{theme}-{w}.png',scale='css')
            checks+=1
        print(theme,checks,'passed', flush=True)
    page.tap('[data-a="go:settings"]')
    assert '0.7.11' in badge.inner_text()
    assert badge.get_attribute('href')==link
    with page.expect_response(link) as response:
        badge.tap()
    assert response.value.status == 204 and response.value.request.is_navigation_request()
    assert urls == [link], urls
    push(page,'ij-direct:7010:7010:0.7.10')
    assert '/releases/tag/android-latest' in badge.get_attribute('href')
    page.goto(base+'/game/?club=bots')
    push(page,'ij-direct:7010:7011:0.7.11')
    assert badge.count()==0
    page.goto(base+'/')
    assert badge.get_attribute('href')==link
    push(page,'ij-direct:7010:7009:0.7.9')
    assert badge.count()==0
    page.reload()
    assert badge.count()==0
    assert errors==[],errors
    print('Release filtering, cached notification, settings, direct tap, silent table and rollback passed')
    browser.close()
