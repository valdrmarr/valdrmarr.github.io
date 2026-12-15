import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const game = resolve(root, existsSync(join(root, '../iron-joker/index.html')) ? '../iron-joker' : '../public');
const webDir = join(root, 'www');
const android = join(root, 'android');
const app = join(android, 'app');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const config = JSON.parse(readFileSync(join(root, 'capacitor.config.json'), 'utf8'));
const cli = createRequire(import.meta.url).resolve('@capacitor/cli/bin/capacitor');

function cap(command) {
  const result = spawnSync(process.execPath, [cli, command, 'android'], {cwd:root, stdio:'inherit'});
  if(result.error) throw result.error;
  if(result.status !== 0) throw new Error('Capacitor failed on ' + command);
}

if (config.webDir !== 'www' || config.appId !== 'io.github.valdrmarr.ironjoker' ||
    config.server.hostname !== 'localhost' || config.server.androidScheme !== 'https' || config.server.url ||
    config.server.cleartext !== false || config.server.allowNavigation?.length ||
    config.android.allowMixedContent !== false || config.android.webContentsDebuggingEnabled !== false) {
  throw new Error('Unexpected game origin or package name');
}
// No child frame may use a legacy WebView bridge. The game is bundled
// locally. Only the shared rooms / profiles server is needed for online play.
const policy = "base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; connect-src 'self' https://iron-joker-playtest.vesternblack.workers.dev wss://iron-joker-playtest.vesternblack.workers.dev";
const index = readFileSync(join(game, 'index.html'), 'utf8')
  .replace('<head>', '<head>\n<meta http-equiv="Content-Security-Policy" content="' + policy + '">')
  .replaceAll('data-relay="same-origin"', 'data-relay="https://iron-joker-playtest.vesternblack.workers.dev"');
if (!/^\d+\.\d+\.\d+$/.test(version) || !index.includes('engine.js?v=' + version) || !index.includes(policy) ||
    !index.includes('profile.js?v=' + version) || !index.includes('profile.css?v=' + version) ||
    !index.includes('data-relay="https://iron-joker-playtest.vesternblack.workers.dev"')) {
  throw new Error('Android and web versions must agree and the relay must use its public HTTPS origin');
}
const [major,minor,patch] = version.split('.').map(Number);
const versionCode = major*1000000+minor*1000+patch;

rmSync(webDir, {recursive:true, force:true});
cpSync(game, webDir, {recursive:true});
writeFileSync(join(webDir,'index.html'),index);
const responsive = join(webDir,'responsive.css');
writeFileSync(responsive,readFileSync(responsive,'utf8').replace(
  /env\(safe-area-inset-(top|bottom|left|right),\s*0px\)/g,
  'max(var(--safe-area-inset-$1, 0px), env(safe-area-inset-$1, 0px))'
));
if (!existsSync(android)) cap('add');
cap('sync');

const target = process.env.IRON_JOKER_TARGET || 'preview';
if (!['play','preview'].includes(target)) throw new Error('Invalid application target');
if (target === 'play' && process.env.BETA_STORE) throw new Error('Refusing to sign Play application with preview credentials');
const packageId = target === 'play' ? config.appId : config.appId + '.preview';
const customGradle = 'iron-joker.gradle';
const build = join(app, 'build.gradle');
const apply = "apply from: '" + customGradle + "'";
const original = readFileSync(build, 'utf8');
if (!original.includes(apply)) writeFileSync(build, original.trimEnd() + '\n' + apply + '\n');
writeFileSync(join(app, customGradle), `android {
    defaultConfig {
        applicationId "${packageId}"
        versionName "${version}"
        versionCode ${versionCode}
    }
    signingConfigs {
        preview {
            if (System.getenv("BETA_STORE")) {
                storeFile file(System.getenv("BETA_STORE"))
                storePassword System.getenv("BETA_PASS")
                keyAlias "preview"
                keyPassword System.getenv("BETA_PASS")
            }
        }
    }
    buildTypes {
        debug {
            applicationIdSuffix ".debug"
        }
        release {
            debuggable false
            ${target === 'preview' ? 'if (System.getenv("BETA_STORE")) signingConfig signingConfigs.preview' : '// Play upload signing is isolated from compilation.'}
        }
    }
    testBuildType "release"
}
`);

const main = join(app, 'src', 'main');
cpSync(join(root,'android-res'), join(main,'res'), {recursive:true});
const labels = join(main, 'res', 'values', 'strings.xml');
const label = config.appName + (target === 'preview' ? ' β' : '');
const strings = readFileSync(labels, 'utf8').replace(
  /(<string name="(?:app_name|title_activity_main)">)[^<]*(<\/string>)/g,
  (_, start, end) => start + label + end
);
if (!strings.includes('<string name="app_name">' + label + '</string>')) throw new Error('Missing application label');
writeFileSync(labels, strings);
const pkg = config.appId.split('.');
const java = join(main, 'java', ...pkg);
if (!existsSync(join(java,'MainActivity.java'))) throw new Error('Unexpected Android namespace');
cpSync(join(root, 'MainActivity.java'), join(java, 'MainActivity.java'));
cpSync(join(root, 'TableOrientationPlugin.java'), join(java, 'TableOrientationPlugin.java'));
const tests = join(app, 'src', 'androidTest', 'java', ...pkg);
mkdirSync(tests, {recursive:true});
cpSync(join(root,'GameSmoke.java'), join(tests,'GameSmoke.java'));

const file = join(main, 'AndroidManifest.xml');
let xml = readFileSync(file, 'utf8')
  .replace('android:allowBackup="true"', 'android:allowBackup="false" android:usesCleartextTraffic="false"')
  .replace('android:icon="@mipmap/ic_launcher"', 'android:icon="@drawable/iron_joker_icon"')
  .replace('android:roundIcon="@mipmap/ic_launcher_round"', 'android:roundIcon="@drawable/iron_joker_icon"');
if (!xml.includes('android:appCategory=')) {
  xml = xml.replace('<application', '<application android:appCategory="game"');
}
const changes = xml.match(/android:configChanges="([^"]+)"/)?.[1].split('|') ?? [];
if (!changes.includes('orientation') || !changes.includes('screenSize')) {
  throw new Error('Activity must keep its WebView alive on rotation');
}
if (!xml.includes('android.permission.ACCESS_NETWORK_STATE')) {
  xml = xml.replace('</manifest>','    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n</manifest>');
}
if (!xml.includes('android:scheme="ironjoker"')) {
  xml = xml.replace('</activity>', `    <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="valdrmarr.github.io" android:path="/iron-joker/" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="iron-joker-playtest.vesternblack.workers.dev" android:path="/" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="ironjoker" android:host="room" />
            </intent-filter>
        </activity>`);
}
for(const token of ['android:appCategory="game"','android:allowBackup="false"','android:usesCleartextTraffic="false"','android:icon="@drawable/iron_joker_icon"','android:scheme="ironjoker"']) {
  if(!xml.includes(token)) throw new Error('Unexpected Android manifest, missing ' + token);
}
writeFileSync(file, xml);
