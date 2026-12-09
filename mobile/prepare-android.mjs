import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const game = resolve(root, '../trick-table');
const webDir = join(root, 'www');
const android = join(root, 'android');
const app = join(android, 'app');
const {version} = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'));
const require = createRequire(import.meta.url);
const cli = require.resolve('@capacitor/cli/bin/capacitor');

function runCap(command) {
  const result = spawnSync(process.execPath, [cli, command, 'android'], {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Capacitor ${command} failed (${result.signal ?? result.status})`);
}

if (config.webDir !== 'www' || config.appId !== 'io.github.valdrmarr.ironjoker') {
  throw new Error('Unexpected Capacitor webDir or application ID');
}
if (!/^\d+\.\d+\.\d+$/.test(version) || !existsSync(join(game, 'index.html'))) {
  throw new Error('Expected a game version and the complete sibling trick-table directory');
}

// www is disposable. Replacing it also drops assets removed between releases.
rmSync(webDir, {recursive: true, force: true});
cpSync(game, webDir, {recursive: true});
if (!existsSync(android)) runCap('add');
runCap('sync');

// Apply our version and build type through a separate Gradle script. This
// keeps repeated syncs idempotent and preserves the generated release config.
const customGradle = 'iron-joker.gradle';
const buildFile = join(app, 'build.gradle');
const originalGradle = readFileSync(buildFile, 'utf8');
const applyLine = `apply from: '${customGradle}'`;
writeFileSync(join(app, customGradle), `android {
    defaultConfig {
        versionCode 1
        versionName "${version}"
    }
    buildTypes {
        debug {
            applicationIdSuffix ".debug"
        }
    }
}
`);
if (!originalGradle.includes(applyLine)) {
  writeFileSync(buildFile, originalGradle.trimEnd() + '\n\n' + applyLine + '\n');
}

const main = join(app, 'src', 'main');
cpSync(join(root, 'android-res'), join(main, 'res'), {recursive: true});
const manifestFile = join(main, 'AndroidManifest.xml');
const manifest = readFileSync(manifestFile, 'utf8');
let updatedManifest = manifest
  .replace('android:icon="@mipmap/ic_launcher"', 'android:icon="@drawable/iron_joker_icon"')
  .replace('android:roundIcon="@mipmap/ic_launcher_round"', 'android:roundIcon="@drawable/iron_joker_icon"');
if (!updatedManifest.includes('android:icon="@drawable/iron_joker_icon"') ||
    !updatedManifest.includes('android:roundIcon="@drawable/iron_joker_icon"')) {
  throw new Error('Unexpected launcher icon definitions in the Android manifest');
}
// The WebView uses connectivity updates when checking whether a room can be joined.
if (!updatedManifest.includes('android.permission.ACCESS_NETWORK_STATE')) {
  updatedManifest = updatedManifest.replace('</manifest>',
    '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n</manifest>');
}
if (updatedManifest !== manifest) writeFileSync(manifestFile, updatedManifest);
