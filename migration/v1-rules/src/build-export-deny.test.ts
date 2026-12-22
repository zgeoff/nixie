import { expect, test } from 'bun:test';
import { buildExportDeny } from './build-export-deny.ts';

function setupTest() {
  return { context: { hostID: 'host', effects: new Map([['log.export', ['log.export']]]) } };
}

test.each<[string, Record<string, unknown>, Record<string, unknown>]>([
  ['on every call', {}, {}],
  ['on a pattern of the name', { tools: ['mail.send', 'log.*'] }, {}],
  [
    "on your own exports in the conversation, which v1's command counted as",
    { effects: ['export'], contexts: ['conversation', 'task'], sources: ['owner'] },
    {},
  ],
  [
    'on some paths',
    { effects: ['export'], checks: [{ arg: 'path', op: 'matches', value: '/mnt/*' }] },
    { checks: [{ arg: 'path', op: 'matches', value: '/mnt/*' }] },
  ],
  [
    'with an exception for one path',
    { effects: ['export'], except: [{ checks: [{ arg: 'path', op: 'eq', value: '/log.db' }] }] },
    { except: [{ checks: [{ arg: 'path', op: 'eq', value: '/log.db' }] }] },
  ],
  [
    'with an exception that never met the export',
    { effects: ['export'], except: [{ tools: ['mail.send'] }] },
    {},
  ],
  [
    'with a condition, an end and a note',
    { effects: ['export'], cel: 'args.path != ""', expires: '2027-01-01T00:00:00Z', note: 'No.' },
    { condition: 'args.path != ""', expiresAtMs: Date.UTC(2027, 0, 1), note: 'No.' },
  ],
])("it denies the host's export for a v1 deny %s", (_case, match, fields) => {
  const ctx = setupTest();
  const deny = buildExportDeny('no-exports', { outcome: 'deny', ...match }, ctx.context);

  expect(deny?.body).toStrictEqual({
    name: 'no-exports',
    ruling: 'deny',
    actors: ['host'],
    effects: ['log.export'],
    ...fields,
  });
});

test.each<[string, Record<string, unknown>]>([
  ['an ask, which never stopped it', { outcome: 'ask', effects: ['export'] }],
  ['an allow', { outcome: 'allow', effects: ['export'] }],
  ['a deny on another effect', { outcome: 'deny', effects: ['send'] }],
  ['a deny on another tool', { outcome: 'deny', tools: ['mail.send'] }],
  ['a deny on task calls', { outcome: 'deny', effects: ['export'], contexts: ['task'] }],
  ['a deny on one task', { outcome: 'deny', effects: ['export'], tasks: ['tidy'] }],
  ['a deny on a destination', { outcome: 'deny', effects: ['export'], destinations: ['*'] }],
  ['a deny on outside sources', { outcome: 'deny', effects: ['export'], sources: ['outside'] }],
  [
    'a deny on an argument the export lacks',
    { outcome: 'deny', checks: [{ arg: 'title', op: 'eq', value: 'leeks' }] },
  ],
  [
    'a deny that excepts the export',
    { outcome: 'deny', effects: ['export'], except: [{ tools: ['log.export'] }] },
  ],
])('it denies the host nothing for %s', (_case, rule) => {
  const ctx = setupTest();

  expect(buildExportDeny('exports', rule, ctx.context)).toBeNull();
});

test('it denies nothing in a distribution without the export', () => {
  const rule = { outcome: 'deny', effects: ['export'] };

  expect(buildExportDeny('no-exports', rule, { hostID: 'host', effects: new Map() })).toBeNull();
});
