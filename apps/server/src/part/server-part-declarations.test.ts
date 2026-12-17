import { expect, test } from 'bun:test';
import { featureIDs } from '@heynixie/contract';
import { planPartOrder } from './plan-part-order';
import { planParts } from './plan-parts';
import { serverPartDeclarations } from './server-part-declarations';

function setupTest() {
  return {
    findDeclaration: (name: string) =>
      serverPartDeclarations.find((candidate) => candidate.name === name),
  };
}

test.each([
  { part: 'turn_input_work', needed: 'erasure_catch_up', reason: 'the repair and intake wait' },
  { part: 'runners', needed: 'turn_input_work', reason: 'no step runs before the repair' },
  { part: 'erasure_watch', needed: 'erasure_catch_up', reason: 'a retry never races the catch-up' },
])('it makes $part need $needed, so $reason', (row) => {
  const ctx = setupTest();
  const declaration = ctx.findDeclaration(row.part);

  expect(declaration?.needs).toContain(row.needed);
});

test('it lets the mcp part read the tools part, which names the tools a proxied name must not take', () => {
  const ctx = setupTest();
  const declaration = ctx.findDeclaration('mcp');

  expect(declaration?.uses).toContain('tools');
});

test.each(['google_tools', 'connections', 'gmail_source'])(
  'it tags the %s part with the google feature',
  (part) => {
    const ctx = setupTest();

    expect(ctx.findDeclaration(part)?.feature).toBe('google');
  },
);

test('it leaves each google part out of the plan when the config has no google section', () => {
  const plan = planParts(['devices', 'mcp'], serverPartDeclarations);

  expect(
    [...plan.leftOut].filter((name) => /google|connections|gmail/u.test(name)).toSorted(),
  ).toStrictEqual(['connections', 'gmail_source', 'google_tools']);
});

test('it plans each google part when the config has a google section', () => {
  const plan = planParts(['devices', 'google', 'mcp'], serverPartDeclarations);

  expect(plan.parts.map((part) => part.name)).toIncludeAllMembers([
    'connections',
    'gmail_source',
    'google_tools',
    'held_credentials',
  ]);
});

test('it keeps the credential backend, which the mcp part reads, in a core part', () => {
  const ctx = setupTest();

  expect([
    ctx.findDeclaration('held_credentials')?.feature,
    ctx.findDeclaration('mcp')?.needs,
  ]).toStrictEqual([undefined, ['inputs', 'server_parts', 'held_credentials']]);
});

test.each(['web_fetch', 'actions', 'tool_endpoint'])(
  'it declares google_tools before %s, which reads it only when it has started',
  (part) => {
    const names = serverPartDeclarations.map((declaration) => declaration.name);

    expect(names.indexOf('google_tools')).toBeLessThan(names.indexOf(part));
  },
);

test.each([
  { part: 'calls', feature: 'voice' },
  { part: 'calls_sweep', feature: 'voice' },
  { part: 'device_streams', feature: 'devices' },
  { part: 'device_wakes', feature: 'devices' },
  { part: 'device_show_clocks', feature: 'devices' },
  { part: 'render', feature: 'devices' },
  { part: 'coding_sweep', feature: 'coding' },
])('it tags the $part part with the $feature feature', (row) => {
  const ctx = setupTest();

  expect(ctx.findDeclaration(row.part)?.feature).toBe(row.feature);
});

test('it leaves each part of calls and devices out of the plan when the config has neither section', () => {
  const plan = planParts(['google', 'mcp'], serverPartDeclarations);

  expect({
    left: [...plan.leftOut].filter((name) => /^(?:calls|device_|render)/u.test(name)).toSorted(),
    planned: plan.parts
      .map((part) => part.name)
      .filter((name) => /^(?:calls|device_|render)/u.test(name)),
  }).toStrictEqual({
    left: [
      'calls',
      'calls_sweep',
      'device_show_clocks',
      'device_streams',
      'device_wakes',
      'render',
    ],
    planned: [],
  });
});

test('it lists no part of calls or devices in the needs of a core part', () => {
  const featured = new Set(
    serverPartDeclarations
      .filter((declaration) => declaration.feature === 'voice' || declaration.feature === 'devices')
      .map((declaration) => declaration.name),
  );

  expect(
    serverPartDeclarations
      .filter((declaration) => declaration.feature === undefined)
      .filter((declaration) => declaration.needs.some((name) => featured.has(name)))
      .map((declaration) => declaration.name),
  ).toStrictEqual([]);
});

test('it tags the mail_source part with the mail feature', () => {
  const ctx = setupTest();

  expect(ctx.findDeclaration('mail_source')?.feature).toBe('mail');
});

test('it omits the mailbox and its arrival source when mail is off', () => {
  const plan = planParts(['devices', 'mcp'], serverPartDeclarations);

  expect([...plan.leftOut]).toIncludeAllMembers(['mail', 'mail_source']);
});

test('it starts the mailbox before the queue and tools, and polls after conversation setup', () => {
  const plan = planParts(
    ['mail'],
    [
      { name: 'inputs', needs: [], start: () => Promise.reject(new Error('never started')) },
      ...serverPartDeclarations,
    ],
  );

  const names = planPartOrder(plan.parts, plan.leftOut).map((part) => part.name);

  expect(
    names.filter((name) =>
      ['mail', 'actions', 'tool_endpoint', 'conversation_task', 'mail_source'].includes(name),
    ),
  ).toStrictEqual(['mail', 'actions', 'tool_endpoint', 'conversation_task', 'mail_source']);
});

test('it tags the spend_watcher part with the spend feature', () => {
  const ctx = setupTest();

  expect(ctx.findDeclaration('spend_watcher')?.feature).toBe('spend');
});

test('it leaves the spend watcher out of the plan when the config has no spendStop section', () => {
  const plan = planParts(['devices', 'mcp'], serverPartDeclarations);

  expect([...plan.leftOut]).toContain('spend_watcher');
});

test.each(['vault', 'vault_default_group'])(
  'it tags the %s part with the vault feature, so a deployment with no vault section plans neither',
  (part) => {
    const ctx = setupTest();

    expect(ctx.findDeclaration(part)?.feature).toBe('vault');
  },
);

test('it makes the default group wait for the vault and the definitions snapshot', () => {
  const ctx = setupTest();

  expect(ctx.findDeclaration('vault_default_group')?.needs).toStrictEqual([
    'vault',
    'definitions_seed',
  ]);
});

test('it starts the default group before the server is ready', () => {
  const ctx = setupTest();

  expect(ctx.findDeclaration('ready')?.uses).toContain('vault_default_group');
});

test('it reads the vault from the context part, so the passkey binder finds it', () => {
  const ctx = setupTest();

  expect(ctx.findDeclaration('context')?.uses).toContain('vault');
});

test('it reads the vault from the tool endpoint part, so a mandate finds its vault groups', () => {
  const ctx = setupTest();

  expect(ctx.findDeclaration('tool_endpoint')?.uses).toContain('vault');
});

test('it starts the push notifier before the pending sweep, so the first sweep’s notices reach it', () => {
  const plan = planParts(featureIDs, [
    { name: 'inputs', needs: [], start: () => Promise.reject(new Error('never started')) },
    ...serverPartDeclarations,
  ]);

  const order = planPartOrder(plan.parts, plan.leftOut).map((declaration) => declaration.name);

  expect(order.indexOf('push_notices')).toBeLessThan(order.indexOf('vault_pending_sweep'));
});
