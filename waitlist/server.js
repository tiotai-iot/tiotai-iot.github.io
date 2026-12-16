// Waitlist for tiotai.com. One endpoint: POST /join (form-encoded: email).
// Signups are appended to $DATA_DIR/waitlist.jsonl; nothing here reads them back out over HTTP.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.PORT || 5000;
const FILE = path.join(process.env.DATA_DIR || './data', 'waitlist.jsonl');
const ORIGIN = process.env.ALLOW_ORIGIN || 'https://tiotai.com';
const MAX_BODY = 2048;
const MAX_PER_HOUR = 10;

fs.mkdirSync(path.dirname(FILE), { recursive: true });
const seen = new Set(
  (fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '')
    .split('\n').filter(Boolean).map((line) => JSON.parse(line).email),
);

// shortcut: in-memory limit, resets on restart; move to Cloudflare rate limiting if abused
const hits = new Map();
setInterval(() => hits.clear(), 3_600_000).unref();

async function readForm(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) return null;
  }
  return new URLSearchParams(body);
}

http.createServer(async (req, res) => {
  const reply = (status, data) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': ORIGIN,
      'Vary': 'Origin',
      // an oversized body is left unread, so the socket cannot be reused
      ...(status === 413 && { Connection: 'close' }),
    });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.method === 'GET' && req.url === '/') return reply(200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/join') return reply(404, { error: 'not_found' });

    // Cloudflare Tunnel sets this header; nginx only listens on loopback behind it
    const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
    const count = (hits.get(ip) || 0) + 1;
    hits.set(ip, count);
    if (count > MAX_PER_HOUR) return reply(429, { error: 'rate_limited' });

    const form = await readForm(req);
    if (!form) return reply(413, { error: 'too_large' });
    // "website" is hidden from people; only bots fill it
    if (form.get('website')) return reply(200, { ok: true });

    const email = (form.get('email') || '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply(400, { error: 'invalid_email' });
    }
    // A repeat signup gets the same answer, so the form cannot be used to test who is on the list
    if (!seen.has(email)) {
      fs.appendFileSync(FILE, JSON.stringify({ email, at: new Date().toISOString() }) + '\n', { mode: 0o600 });
      seen.add(email);
    }
    reply(200, { ok: true });
  } catch (err) {
    console.error(err);
    reply(500, { error: 'server_error' });
  }
}).listen(PORT, () => console.log(`waitlist listening on ${PORT}`));
