"""Check that the APK includes the complete client, including offline files."""
import hashlib
import pathlib
import sys
import zipfile

root = pathlib.Path('mobile/www')
bundle = sys.argv[1].endswith('.aab')
prefix = 'base/assets/public/' if bundle else 'assets/public/'
with zipfile.ZipFile(sys.argv[1]) as apk:
    if apk.testzip():
        sys.exit('Bad APK entry')
    required = {
        'index.html','engine.js','app.js','rooms-ui.js','responsive.css','motion.js',
        'quick-menu.css','orientation.js','orientation.css','landscape-table.css','landscape-screens.css',
        'profile.js', 'profile.css', 'server-rooms.js', 'privacy.html', 'delete.html'
    }
    if bundle:
        manifest = apk.read('base/manifest/AndroidManifest.xml')
        app = b'io.github.valdrmarr.ironjoker'
        if app not in manifest or app+b'.preview' in manifest:
            sys.exit('Wrong Play application ID')
        if any(n.upper().endswith(('.RSA','.EC','.DSA')) and n.startswith('META-INF/') for n in apk.namelist()):
            sys.exit('Expected an unsigned bundle')
    count = 0
    for resource in sorted(root.rglob('*')):
        if not resource.is_file():
            continue
        name = resource.relative_to(root).as_posix()
        if any(part.startswith('.') for part in resource.parts):
            continue
        data = apk.read(prefix + name)
        if not data or hashlib.sha256(data).digest() != hashlib.sha256(resource.read_bytes()).digest():
            sys.exit('Mismatched or missing file ' + name)
        required.discard(name)
        count += 1
    if required:
        sys.exit('Missing required game resources: ' + ', '.join(sorted(required)))
    if any(n.lower().endswith(('.keystore','.jks','.p12','.key')) for n in apk.namelist()):
        sys.exit('Unexpected private material in APK')
    print(f'Checked all {count} client files')
