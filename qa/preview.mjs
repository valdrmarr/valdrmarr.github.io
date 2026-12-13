// Build a standalone Cloudflare test site. Never copy a repository, .env,
// Wrangler state, local test data or production configuration into assets.
import {readFile, writeFile, mkdir, cp, mkdtemp, copyFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {tmpdir} from "node:os";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../",import.meta.url));
const out = process.argv[2] ? resolve(process.argv[2]) : await mkdtemp(join(tmpdir(),"joker-qa-"));
if (process.argv[2]) await mkdir(out);
const server = join(root,"room-service");
const assets = join(out,"public");
await mkdir(join(out,"drizzle"));
for (const path of ["worker.mjs","drizzle/0000_rooms.sql","drizzle/0001_closed.sql"]) {
  await copyFile(join(server,path),join(out,path));
}
const config = JSON.parse(await readFile(join(server,"wrangler.jsonc"),"utf8"));
const pkg = JSON.parse(await readFile(join(server,"package.json"),"utf8"));
config.name = pkg.name = config.d1_databases[0].database_name = "iron-joker-playtest";
config.assets = {directory:"./public"};
assert.equal(config.d1_databases[0].database_id,undefined);
for (const [file,source] of [["package.json",pkg],["wrangler.jsonc",config]]) {
  await writeFile(join(out,file),JSON.stringify(source,null,2)+"\n");
}
await cp(join(root,"trick-table"),assets,{recursive:true,filter:path=>
  !path.split(/[\\/]/).some(s=>s.startsWith(".") || s==="node_modules") &&
  (!/\.[^/\\.]+$/.test(path) || /\.(?:html|css|m?js|webp|svg|txt|woff2|wav)$/.test(path))
});
const page = join(assets,"index.html");
const html = (await readFile(page,"utf8"))
  .replace('data-relay=""','data-relay="same-origin"')
  .replace('https://valdrmarr.github.io/trick-table/?','./?')
  .replace('<title>Ирон Джокер · Стол взяток</title>',
    '<meta name="robots" content="noindex,nofollow">\n<title>Ирон Джокер · Тест 0.5.0</title>')
  .replace('class="lobby-format">Пять пулек','class="lobby-format">Тест · 0.5.0');
assert.ok(html.includes('data-relay="same-origin"') && html.includes('Тест · 0.5.0'));
assert.ok(!html.includes('valdrmarr.github.io'));
await writeFile(page,html);
await writeFile(join(assets,"_headers"),"/*\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Cache-Control: no-cache\n");
console.log(out);
