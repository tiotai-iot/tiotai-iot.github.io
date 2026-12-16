import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'waitlist-'));
const file = path.join(dir, 'waitlist.jsonl');
const url = 'http://127.0.0.1:5099';
let server;

async function start() {
  server = spawn(process.execPath, ['server.js'], {
    cwd: import.meta.dirname,
    env: { ...process.env, PORT: '5099', DATA_DIR: dir },
  });
  await once(server.stdout, 'data');
}
async function stop() {
  server.kill();
  await once(server, 'exit');
}
const join = (fields, ip = '1.1.1.1') => fetch(`${url}/join`, {
  method: 'POST', body: new URLSearchParams(fields), headers: { 'cf-connecting-ip': ip },
});
const rows = () => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

after(() => fs.rmSync(dir, { recursive: true }));

test('waitlist', async () => {
  await start();

  const ok = await join({ email: ' Asha@Example.com ' });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://tiotai.com');
  assert.equal(rows()[0].email, 'asha@example.com');

  assert.equal((await join({ email: 'asha@example.com' })).status, 200);
  assert.equal((await join({ email: 'bot@example.com', website: 'x' })).status, 200);
  assert.equal((await join({ email: 'not-an-email' })).status, 400);
  assert.equal((await join({})).status, 400);
  assert.equal((await join({ email: 'a@b.co', pad: 'x'.repeat(5000) })).status, 413);
  assert.equal(rows().length, 1);
  assert.equal((await fetch(`${url}/waitlist.jsonl`)).status, 404);

  // the list and its duplicate check survive a restart
  await stop();
  await start();
  await join({ email: 'asha@example.com' });
  assert.equal(rows().length, 1);

  for (let i = 0; i < 10; i++) await join({ email: 'bad' }, '2.2.2.2');
  assert.equal((await join({ email: 'late@example.com' }, '2.2.2.2')).status, 429);
  await stop();
});
