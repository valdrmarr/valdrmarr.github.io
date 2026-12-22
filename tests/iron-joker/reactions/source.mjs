import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';

// Read the checkout directly. The release page loads ClubTransport before rooms.js.
const root = fileURLToPath(new URL('../../../iron-joker/',import.meta.url));
export const transport = process.env.JOKER_TEST_FALLBACK !== '1';
const files = ['game/engine.js','game/net-game.js', ...(transport ? ['transport.js'] : []),
  'game/rooms.js','game/server-rooms.js','game/reactions.js'];
export const scripts = files.map(file => new Script(
  readFileSync(resolve(root,file),'utf8'), {filename:'iron-joker/'+file}
));
