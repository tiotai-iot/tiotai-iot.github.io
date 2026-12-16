// Exercises the code inside n8n-workflow.json, so it also fails if the workflow was not rebuilt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handle } from './server.js';
import { check, decide } from './logic.js';

const token = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const join = (n, extra) => handle({ email: `p${n}@example.com`, token: token(n), ...extra });

test('the workflow holds the current rules', () => {
  const file = fs.readFileSync(new URL('n8n-workflow.json', import.meta.url), 'utf8');
  for (const rule of [check, decide]) assert.ok(file.includes(JSON.stringify(String(rule)).slice(1, -1)));
});

test('waitlist', () => {
  assert.deepEqual(join(1).reply, { ok: true, position: 1, tier: 'early', code: '00000001' });
  assert.equal(join(2).reply.position, 2);
  assert.equal(join(1).reply.position, 1, 'a retry keeps the place');

  // someone else typing a known address learns no position and cannot edit it
  assert.deepEqual(handle({ email: 'P1@example.com', token: token(9) }).reply, { ok: true, known: true });
  assert.equal(handle({ email: 'p1@example.com', token: token(9), step: 'details', role: 'manager' }).status, 403);

  // details and a pilot move a manager to the front
  const partner = join(2, { step: 'details', role: 'manager', units: '120', pilot: 'yes' }).reply;
  assert.deepEqual([partner.position, partner.tier], [1, 'design']);
  assert.equal(join(3, { step: 'details' }).status, 403, 'details need a signup first');
  join(3);
  assert.equal(join(3, { step: 'details', role: 'manager', units: '49', pilot: 'yes' }).reply.tier, 'priority');

  // a referral lifts both people
  join(4); join(5);
  assert.equal(join(5).reply.position, 5);
  assert.equal(join(6, { ref: '00000005' }).reply.tier, 'priority');
  assert.equal(join(5).reply.position, 4, 'one referral passes the other email-only signups');
  assert.equal(join(7, { ref: 'nobody' }).reply.tier, 'early');

  assert.equal(handle({ email: 'nope', token: token(8) }).status, 400);
  assert.equal(handle({ email: 'a@b.co' }).status, 400);
  assert.deepEqual(handle({ email: 'bot@b.co', website: 'x' }).reply, { ok: true });
  assert.equal(check({ email: 'a@b.co', token: token(1), step: 'details', units: '-5', role: 'x' }).details.units, 0);
});
