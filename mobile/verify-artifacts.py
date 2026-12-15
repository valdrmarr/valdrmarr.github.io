"""Check that the APK includes the complete client, including offline files."""
import hashlib
import pathlib
import sys
import zipfile

root = pathlib.Path('mobile/www')
with zipfile.ZipFile(sys.argv[1]) as apk:
    if apk.testzip():
        sys.exit('Bad APK entry')
    required = {
        'index.html','engine.js','app.js','rooms-ui.js','responsive.css','motion.js',
        'orientation.js','orientation.css','landscape-table.css','landscape-screens.css'
    }
    count = 0
    for resource in sorted(root.rglob('*')):
        if not resource.is_file():
            continue
        name = resource.relative_to(root).as_posix()
        if any(part.startswith('.') for part in resource.parts):
            continue
        data = apk.read('assets/public/' + name)
        if not data or hashlib.sha256(data).digest() != hashlib.sha256(resource.read_bytes()).digest():
            sys.exit('Mismatched or missing file ' + name)
        required.discard(name)
        count += 1
    if required:
        sys.exit('Missing required game resources: ' + ', '.join(sorted(required)))
    if any(n.lower().endswith(('.keystore','.jks','.p12','.key')) for n in apk.namelist()):
        sys.exit('Unexpected private material in APK')
    print(f'Checked all {count} client files')
