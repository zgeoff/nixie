import { expect, test } from 'bun:test';
import { collectServerPlan } from './collect-server-plan.ts';

function setupTest() {
  return {
    row: {
      server_id: 'orchard',
      state: 'added',
      url: 'https://orchard.example/mcp',
      client_id: 'nixie-orchard',
      scope: ' trees.read  trees.write',
      private_range: '10.0.0.0/8',
      changed_at: 1000,
    },
    facts: {
      descriptions: new Map([['orchard', 'Counts trees.']]),
      isUsedName: (name: string) => name === 'time',
      headAtMs: 5000,
    },
  } as const;
}

test('it brings an added server with your description and each scope as one word', () => {
  const ctx = setupTest();

  expect(collectServerPlan([ctx.row], ctx.facts)).toStrictEqual({
    servers: [
      {
        name: 'orchard',
        url: 'https://orchard.example/mcp',
        within: '10.0.0.0/8',
        about: 'Counts trees.',
        clientID: 'nixie-orchard',
        scopes: ['trees.read', 'trees.write'],
        atMs: 1000,
      },
    ],
    leftOut: [],
  });
});

test('it takes the time that v1 last ran for a server whose record is gone', () => {
  const ctx = setupTest();
  const plan = collectServerPlan([{ ...ctx.row, changed_at: null }], ctx.facts);

  expect(plan.servers[0]?.atMs).toBe(5000);
});

test.each([
  ['a server that v1 removed', { state: 'removed' }, 'it was removed from v1'],
  [
    'a server that waited for your yes',
    { state: 'held', url: null },
    'it was never approved in v1, so connect it on the Servers page',
  ],
  [
    'a server with the name of a part of nixie',
    { server_id: 'time' },
    'a part of nixie has its name, so connect it on the Servers page under another one',
  ],
] as const)('it leaves out %s, with the reason', (_name, changes, reason) => {
  const ctx = setupTest();
  const row = { ...ctx.row, ...changes };

  expect(collectServerPlan([row], ctx.facts)).toStrictEqual({
    servers: [],
    leftOut: [{ name: row.server_id, reason }],
  });
});
