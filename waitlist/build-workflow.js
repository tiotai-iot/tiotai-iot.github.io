// Writes n8n-workflow.json from logic.js. Run `npm run build` after changing the rules.
import fs from 'node:fs';
import { check, decide } from './logic.js';

const TABLE = 'Tiotai priority waitlist';
const COLUMNS = {
  email: 'string', tier: 'string', score: 'number', name: 'string', company: 'string', role: 'string', units: 'number',
  pilot: 'boolean', systems: 'string', city: 'string', detailed: 'boolean', code: 'string', referredBy: 'string', token: 'string',
};
const main = (...outputs) => ({ main: outputs.map((name) => [{ node: name, type: 'main', index: 0 }]) });
let count = 0;
const node = (name, type, typeVersion, position, parameters, extra = {}) => ({
  id: `b2d1f1d2-00${String(++count).padStart(2, '0')}-4000-8000-000000000001`,
  name, type: `n8n-nodes-base.${type}`, typeVersion, position, parameters, ...extra,
});
const isTrue = (value) => ({
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
    combinator: 'and',
    conditions: [{ id: 'yes', leftValue: value, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  },
  options: {},
});
const reply = { respondWith: 'json', options: {} };

const workflow = {
  name: 'Tiotai priority waitlist',
  nodes: [
    node('Form received', 'webhook', 2, [0, 0], {
      httpMethod: 'POST', path: 'tiotai/priority', responseMode: 'responseNode', options: { allowedOrigins: 'https://tiotai.com' },
    }, { webhookId: '3f5c2c1e-8a0b-4f5e-b6f0-5d7c1f0f9a22' }),
    node('Check it', 'code', 2, [220, 0], {
      jsCode: `${check}\n\nreturn [{ json: check($input.first().json.body ?? {}) }];`,
    }),
    node('Good request?', 'if', 2.2, [440, 0], isTrue('={{ $json.ok }}')),
    node('Make sure the table exists', 'dataTable', 1.1, [660, -100], {
      resource: 'table', operation: 'create', tableName: TABLE,
      columns: { column: Object.entries(COLUMNS).map(([name, type]) => ({ name, type })) }, options: { createIfNotExists: true },
    }),
    node('Read the list', 'dataTable', 1.1, [880, -100], {
      resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: '={{ $json.id }}' }, returnAll: true,
    }, { alwaysOutputData: true }),
    node('Work out the place', 'code', 2, [1100, -100], {
      jsCode: `${decide}\n\nconst rows = $input.all().map((item) => item.json).filter((row) => row.email);
const result = decide($('Check it').first().json, rows);
// one item per row to save; the answer travels on each
return (result.save.length ? result.save : [{}]).map((row) => ({
  json: { row, save: result.save.length > 0, status: result.status, reply: result.reply },
}));`,
    }),
    node('Anything to save?', 'if', 2.2, [1320, -100], isTrue('={{ $json.save }}')),
    node('Save', 'dataTable', 1.1, [1540, -200], {
      resource: 'row', operation: 'upsert',
      dataTableId: { __rl: true, mode: 'id', value: "={{ $('Make sure the table exists').first().json.id }}" },
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'email', condition: 'eq', keyValue: '={{ $json.row.email }}' }] },
      columns: {
        mappingMode: 'defineBelow', matchingColumns: [],
        value: Object.fromEntries(Object.keys(COLUMNS).map((name) => [name, `={{ $json.row.${name} }}`])),
        schema: Object.entries(COLUMNS).map(([id, type]) => ({
          id, displayName: id, required: false, defaultMatch: false, display: true, type, readOnly: false, removed: false,
        })),
      },
      options: {},
    }),
    node('Answer', 'respondToWebhook', 1.1, [1760, -100], {
      ...reply,
      responseBody: "={{ $('Work out the place').first().json.reply }}",
      options: { responseCode: "={{ $('Work out the place').first().json.status }}" },
    }, { executeOnce: true }),
    node('Not saved', 'respondToWebhook', 1.1, [660, 120], {
      ...reply, responseBody: '={{ $json.reply }}', options: { responseCode: '={{ $json.status }}' },
    }),
  ],
  connections: {
    'Form received': main('Check it'),
    'Check it': main('Good request?'),
    'Good request?': main('Make sure the table exists', 'Not saved'),
    'Make sure the table exists': main('Read the list'),
    'Read the list': main('Work out the place'),
    'Work out the place': main('Anything to save?'),
    'Anything to save?': main('Save', 'Answer'),
    Save: main('Answer'),
  },
  active: false,
  settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none' },
};
fs.writeFileSync(new URL('n8n-workflow.json', import.meta.url), `${JSON.stringify(workflow, null, 2)}\n`);
