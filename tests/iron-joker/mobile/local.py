"""Loopback-only test server. It serves the checked-out game, never a deployed URL."""
import http.server
import json
import os
from pathlib import Path
import subprocess
import threading
from urllib.parse import parse_qs, urlsplit

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get('IJ_ROOT', HERE.parents[2])).resolve()
GAME = ROOT / 'iron-joker/game'
SAVES = {'own': 'premium', 'joker': 'lead', 'replies': 'last', 'sheet': 'last', 'trick': 'last'}


def start():
    saves = json.loads(subprocess.check_output(['node', HERE / 'fixtures.cjs', GAME / 'engine.js']))
    index = (GAME / 'index.html').read_text(encoding='utf-8')

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(ROOT), **kwargs)

        def log_message(self, *args):
            pass

        def send_bytes(self, data, kind):
            self.send_response(200)
            self.send_header('Content-Type', kind + '; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Security-Policy',
                             "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                             "script-src 'self' 'unsafe-inline'; connect-src 'self'; "
                             "base-uri 'self'; form-action 'none'")
            self.end_headers()
            self.wfile.write(data)

        def do_HEAD(self):
            self.send_error(405)

        def do_GET(self):
            url = urlsplit(self.path)
            if url.path == '/iron-joker/game/':
                scene = parse_qs(url.query).get('case', [''])[0]
                data = saves.get(SAVES.get(scene, scene))
                if not data:
                    return self.send_error(400)
                init = """<script>
                    window.errors = [];
                    addEventListener('error', e => { if (e.message) errors.push(e.message) });
                    localStorage.setItem('ij-club-070:guest:trick-table.match.v1', JSON.stringify(%s));
                    localStorage.setItem('ij-club-070:guest:iron-joker.card-motion', 'reduced');
                </script>""" % json.dumps(data).replace('<', r'\u003c')
                html = index.replace('<head>', '<head>' + init, 1)
                html = html.replace('</body>', '<script src="/audit.js"></script></body>')
                return self.send_bytes(html.encode(), 'text/html')
            if url.path == '/audit.js':
                return self.send_bytes((HERE / 'audit.js').read_bytes(), 'text/javascript')
            file = Path(self.translate_path(self.path)).resolve()
            if not file.is_relative_to(ROOT / 'iron-joker') or not file.is_file():
                return self.send_error(404)
            return super().do_GET()

    class Server(http.server.ThreadingHTTPServer):
        request_queue_size = 128

    server = Server(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f'http://127.0.0.1:{server.server_port}/iron-joker/game/?club=solo&case='
