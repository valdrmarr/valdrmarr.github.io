"""Generate Android-only assets without writing to the published web client."""
from pack import build, once, ENTRY
from pathlib import Path
import shutil
import sys

home = Path(__file__).resolve().parent
client, apk, www = map(Path, sys.argv[1:])
build(client, apk, www)
for asset in ['ij-update.js', 'ij-update.css']:
    shutil.copyfile(home / asset, www / asset)
for name in ENTRY:
    page = www / name
    tag = '<script src="/ij-native.js"></script>'
    src = once(page.read_text(), tag, tag+'\n<script src="/ij-update.js"></script>')
    if name == 'index.html':
        src = once(src, '</head>', '<link rel="stylesheet" href="/ij-update.css">\n</head>')
    page.write_text(src)
menu = www / 'menu.js'
src = once(menu.read_text(), "Версия 0.7.9.", "Версия 0.7.10.")
menu.write_text(once(src, " paint();\n $('soundSlot')",
                     " paint();\n window.IJDirect.paint();\n $('soundSlot')"))
privacy = www / 'privacy.html'
marker = '<h2 id="delete">'
privacy.write_text(once(privacy.read_text(), marker, '<p>При запуске или возвращении в игру приложение проверяет версию APK на GitHub. GitHub видит сетевой адрес и технические данные запроса. Имя игрока, код доступа и данные партий в запрос не входят. Для скачивания обновления нажми «Обновить».</p>\n'+marker))
