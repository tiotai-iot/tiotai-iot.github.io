// Local stand-in for the n8n workflow, so the form can be tried without it. Runs the code inside
// n8n-workflow.json and forgets everything when it stops. Not for hosting.
import http from 'node:http';
import fs from 'node:fs';

const { nodes } = JSON.parse(fs.readFileSync(new URL('n8n-workflow.json', import.meta.url)));
const run = (name, input, before) => new Function('$input', '$', nodes.find((node) => node.name === name).parameters.jsCode)(
  { first: () => input[0], all: () => input }, () => ({ first: () => ({ json: before }) }),
);
let rows = [];

export function handle(body) {
  const request = run('Check it', [{ json: { body } }])[0].json;
  if (!request.ok) return request;
  const items = run('Work out the place', rows.length ? rows.map((json) => ({ json })) : [{ json: {} }], request);
  for (const { json } of items.filter((item) => item.json.save)) {
    const old = rows.find((row) => row.email === json.row.email);
    if (old) Object.assign(old, json.row);
    else rows.push({ ...json.row, id: rows.length + 1 });
  }
  return items[0].json;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { status, reply } = handle(Object.fromEntries(new URLSearchParams(body)));
    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(reply));
  }).listen(5055, '127.0.0.1', () => console.log('waitlist stand-in on http://localhost:5055'));
}
