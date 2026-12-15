import {execFileSync} from "node:child_process";
import {cpSync, existsSync, readFileSync, writeFileSync, rmSync, statSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const root = dirname(fileURLToPath(import.meta.url));
const read = p => readFileSync(p, "utf8");
const {version, dependencies} = JSON.parse(read(join(root, "package.json")));
const config = JSON.parse(read(join(root, "capacitor.config.json")));
const dir = resolve(root, "../..");
const game = join(dir, existsSync(join(dir, "iron-joker/index.html")) ? "iron-joker" : "public");
const www = join(root, "www");
const ios = join(root, "ios/App");
const app = join(ios, "App");
const target = join(ios, "App.xcodeproj/project.pbxproj");
const command = (cmd, args) => execFileSync(cmd, args, {cwd:root, stdio:"inherit"});
const server = "https://iron-joker-playtest.vesternblack.workers.dev";
assert.equal(config.webDir, "www");
assert.equal(config.appId, "io.github.valdrmarr.ironjoker.beta");
assert.equal(config.server.iosScheme, "capacitor");
assert.equal(config.server.hostname, "localhost");
assert(!config.server.url && !config.server.allowNavigation);
assert.match(version, /^\d+\.\d+\.\d+$/);
const [major, minor, patch] = version.split(".").map(Number);
const build = process.env.IOS_BUILD_NUMBER || String(major*1000000+minor*1000+patch);
assert.match(build, /^[1-9]\d{0,3}(?:\.\d{1,2}){0,2}$/, "Check build number");
const productId = process.env.IOS_BUNDLE_ID || config.appId;
assert.match(productId, /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+){2,}$/);
const index = read(join(game, "index.html"))
  .replaceAll('data-relay="same-origin"', 'data-relay="'+server+'"');
assert(index.includes('data-relay="'+server+'"'));
assert(index.includes("viewport-fit=cover"));
const resources = [...index.matchAll(/(?:src|href)="([a-z0-9_.-]+\.(?:js|css))\?v=([0-9.]+)"/gi)];
assert(resources.length >= 45, "Incomplete game resources");
for(const [,file,webVersion] of resources) {
  assert.equal(webVersion, version, file+" version mismatch");
  assert(statSync(join(game,file)).size>0,file+" missing");
}
for (const name of ["orientation.js", "server-rooms.js", "engine.js", "quick-menu.css", "profile.js", "profile.css"]) {
  assert(index.includes(name+"?v="+version) && existsSync(join(game,name)), "Check "+name+" and game version");
}
assert(index.includes('id="profile-open"'), "Missing account entry in lobby");
for (const name of ["privacy.html", "delete.html"]) {
  assert(statSync(join(game,name)).size>0, "Missing "+name);
}
// Do not ship stale or removed files when re-running the generator.
rmSync(www,{recursive:true,force:true});
cpSync(game, www, {recursive:true});
writeFileSync(join(www,"index.html"),index);
if (process.argv.includes("--web-only")) {
  console.log("iOS bundle staged", version, build);
  process.exit(0);
}
assert.equal(process.platform, "darwin", "Native build requires macOS and Xcode");
const executable = createRequire(import.meta.url).resolve("@capacitor/cli/bin/capacitor");
if (!existsSync(target)) command(process.execPath,[executable, "add", "ios", "--packagemanager", "CocoaPods"]);
assert(existsSync(join(ios, "Podfile")), "Use a fresh iOS project with CocoaPods");
command(process.execPath,[executable, "sync", "ios"]);

// Compile both native dependencies from the pinned npm package. Do not fetch
// prebuilt binary frameworks or relax any download integrity checks.
const pods = read(join(ios, "Podfile.lock"));
const capVersion = dependencies["@capacitor/ios"];
for(const name of ["Capacitor","CapacitorCordova"]) {
  assert(pods.includes(name+" ("+capVersion+")"), "Check "+name+" source version");
}
assert(pods.includes("node_modules/@capacitor/ios") && existsSync(join(ios, "App.xcworkspace")));

let project = read(target).replaceAll(/CURRENT_PROJECT_VERSION = [^;]+;/g,"CURRENT_PROJECT_VERSION = "+build+";")
  .replaceAll(/MARKETING_VERSION = [^;]+;/g, "MARKETING_VERSION = "+version+";")
  .replaceAll(/IPHONEOS_DEPLOYMENT_TARGET = [^;]+;/g,"IPHONEOS_DEPLOYMENT_TARGET = 16.0;")
  .replaceAll(/TARGETED_DEVICE_FAMILY = [^;]+;/g,'TARGETED_DEVICE_FAMILY = "1";');
project = project.replaceAll(/PRODUCT_BUNDLE_IDENTIFIER = [^;]+;/g,"PRODUCT_BUNDLE_IDENTIFIER = "+productId+";");
assert(project.includes(productId) && project.includes("SceneDelegate.swift in Sources"));
if (!project.includes("PrivacyInfo.xcprivacy in Resources")) {
  const ref = "FB6D38C6E4E741C590CCBB19";
  const item = "419607CD3FDC43AD8EB330F7";
  project = project.replace("/* Begin PBXBuildFile section */",
    "$&\n\t\t"+item+" /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = "+ref+"; };")
    .replace("/* Begin PBXFileReference section */",
      "$&\n\t\t"+ref+" /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = \"<group>\"; };")
    .replace(/(\s+)[A-F0-9]{24} \/\* Info\.plist \*\/,/, "$&$1"+ref+" /* PrivacyInfo.xcprivacy */,")
    .replace(/(\s+)[A-F0-9]{24} \/\* Assets\.xcassets in Resources \*\/,/, "$&$1"+item+" /* PrivacyInfo.xcprivacy in Resources */,");
}
assert.equal(project.match(/PrivacyInfo\.xcprivacy in Resources/g)?.length,2);
writeFileSync(target, project);
cpSync(join(root,"PrivacyInfo.xcprivacy"),join(app,"PrivacyInfo.xcprivacy"));
writeFileSync(join(app, "SceneDelegate.swift"), read(join(root,"SceneDelegate.swift"))+"\n"+read(join(root,"SimulatorSmoke.swift")));

const infoFile = join(app, "Info.plist");
const info = JSON.parse(execFileSync("plutil", ["-convert","json","-o","-",infoFile],{encoding:"utf8"}));
// The AppDelegate selects SceneDelegate. Construct the game controller once.
delete info.UIMainStoryboardFile;
for (const scenes of Object.values(info.UIApplicationSceneManifest.UISceneConfigurations)) {
  for (const scene of scenes) delete scene.UISceneStoryboardFile;
}
info.CFBundleDisplayName = config.appName;
info.CFBundleDevelopmentRegion = "ru";
info.CFBundleURLTypes = [{CFBundleURLName:productId,CFBundleURLSchemes:["ironjoker"]}];
info.UIUserInterfaceStyle = "Dark";
info.UISupportedInterfaceOrientations = ["Portrait","LandscapeLeft","LandscapeRight"].map(x=>"UIInterfaceOrientation"+x);
writeFileSync(infoFile, JSON.stringify(info));
command("plutil",["-convert","xml1",infoFile]);
command("plutil",["-lint",infoFile,join(app,"PrivacyInfo.xcprivacy")]);

const assets = join(app, "Assets.xcassets");
const icon = join(assets, "AppIcon.appiconset");
const splash = join(assets, "Splash.imageset");
const images = p => JSON.parse(read(join(p,"Contents.json"))).images.map(v=>join(p,v.filename));
const splashFiles = images(splash);
command("xcrun",["swift",join(root,"Brand.swift"),images(icon)[0],splashFiles[0]]);
for(const path of splashFiles.slice(1)) cpSync(splashFiles[0], path);
assert.equal(read(join(app,"public/index.html")), index);
for(const [,file] of resources) assert.deepEqual(readFileSync(join(app,"public",file)),readFileSync(join(game,file)),file);
console.log("Verified",resources.length,"client scripts and styles");
console.log("Prepared iPhone app", version, build);
