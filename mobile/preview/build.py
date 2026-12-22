"""Build an isolated evaluation package. Does not change the direct release or its update channel."""
import os
import shutil
import sys
import subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
out = Path(sys.argv[1]).resolve()
source = here.parent / 'direct'
web = here.parents[1] / 'iron-joker'
test = out / 'src'
out.mkdir(parents=True, exist_ok=True)
shutil.copytree(source, test)
def change(file, old, new, expected=1):
    p = test / file
    text = p.read_text()
    if text.count(old) != expected: raise RuntimeError((file, old, text.count(old)))
    p.write_text(text.replace(old, new))

origin='io.github.valdrmarr.ironjoker.direct'
package='io.github.valdrmarr.ironjoker.preview0710'
label='Iron Joker Тест'
change('shell/AndroidManifest.xml',origin,package,2)
change('shell/stable-ids.txt',origin,package,5)
change('shell/res/values/game.xml','>Iron Joker<','>'+label+'<')
f='shell/build.py'
change(f, '    actual = manifest(result)', f"    expected = expected.replace('{origin}', '{package}')\n    actual = manifest(result)")
change(f, "dump(original, 'resources') == dump(result, 'resources')", f"dump(original, 'resources').replace('{origin}', '{package}').replace('Iron Joker', '{label}') == dump(result, 'resources')")
change(f, 'after == badging.replace(', f"after == badging.replace('{origin}', '{package}').replace('Iron Joker', '{label}').replace(")
change(f, 'for k, v in original_res.items()),', "for k, v in original_res.items() if k != 'resources.arsc'),")
change(f, "            require(all(final.read(k) == v.read_bytes()", "            require(final.read('resources.arsc') != original_res['resources.arsc'], 'Expected preview resources')\n            require(all(final.read(k) == v.read_bytes()")
# This disposable build cannot be updated in place from the direct channel.
change('src/UpdateApplication.java','        int installed;',f'        if ("{package}".equals(getPackageName())) return;\n        int installed;')
(test/'ij-update.js').write_text("""(() => {
  'use strict';
  function paint() {
    const settings = document.querySelector('.v-settings .settings section');
    if (!settings || settings.querySelector('#ij-preview-note')) return;
    const note = document.createElement('p');
    note.id = 'ij-preview-note';
    note.textContent = 'Тестовая версия 0.7.10. Сохранения хранятся отдельно от основной игры.';
    settings.prepend(note);
  }
  window.IJDirect = Object.freeze({paint});
})();
""")
(test/'ij-update.css').write_text("#ij-preview-note{font:500 14px/1.4 IJText,sans-serif;color:#f1d698;margin:0 0 12px;white-space:normal}\n")
f='prepare.py'
s=(test/f).read_text()
s=s[:s.index('privacy =')] + """privacy = www / 'privacy.html'
menu.write_text(once(menu.read_text(), 'Версия 0.7.10.', 'Тестовая версия 0.7.10.'))
"""
(test/f).write_text(s)
subprocess.run(['bash', test/'assemble.sh',out/'build',web],check=True)
