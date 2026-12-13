import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import worker from '../room-service/worker.mjs';

export async function serveRelay(origin) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  sqlite.exec(readFileSync(new URL('../room-service/drizzle/0000_rooms.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args=[]) => {
    const statement = sqlite.prepare(sql);
    return {
      bind: (...values) => prepare(sql, values),
      first: () => statement.get(...args),
      run: () => ({meta: statement.run(...args)}),
      all: () => ({results: statement.all(...args)})
    };
  };
  const DB = {
    prepare,
    batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results=statements.map(s=>s.all());
        sqlite.exec('COMMIT');
        return results;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const server = http.createServer(async (req,res) => {
    try {
      const body = [];
      for await (const data of req) body.push(data);
      const request = new Request('http://127.0.0.1' + req.url, {
        method: req.method, headers: req.headers, body: body.length ? Buffer.concat(body) : undefined
      });
      const reply = await worker.fetch(request, {DB, GAME_ORIGIN:origin}, {waitUntil(p) { p.catch(console.error); }});
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      res.end(Buffer.from(await reply.arrayBuffer()));
    } catch (error) {
      console.error(error);
      res.writeHead(500).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close() { server.closeAllConnections(); server.close(); sqlite.close(); }
  };
}
