import { expect, test } from 'bun:test';
import { buildServerFacts } from '../test-utils/build-server-facts';
import type { ServerFacts } from '../types';
import { planServerStart } from './plan-server-start';
import type { HeldServer } from './plan-server-start';

test('it applies at once a server that the log has never held', () => {
  const steps = planServerStart({ tracker: buildServerFacts() }, []);

  expect(steps).toStrictEqual([
    {
      action: 'apply',
      serverID: 'tracker',
      facts: buildServerFacts(),
      isNewGrant: true,
    },
  ]);
});

test('it does nothing for a server whose entry matches the facts in use', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'added',
    inUse: buildServerFacts(),
    requested: null,
    proposalID: null,
  };

  expect(planServerStart({ tracker: buildServerFacts() }, [held])).toStrictEqual([]);
});

test.each<{ title: string; asked: Partial<ServerFacts>; isNewGrant?: true }>([
  {
    title: 'a new URL',
    asked: { url: 'https://tracker.example.org/v2/mcp' },
    isNewGrant: true,
  },
  { title: 'a new client ID', asked: { clientID: 'nixie-9' }, isNewGrant: true },
  { title: 'one more scope', asked: { scope: 'read write admin' } },
  { title: 'a range where there was none', asked: { privateRange: '10.0.0.0/24' } },
])('it applies at once the facts of an added server whose entry has $title', (row) => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'added',
    inUse: buildServerFacts(),
    requested: null,
    proposalID: null,
  };

  const steps = planServerStart({ tracker: buildServerFacts(row.asked) }, [held]);

  expect(steps).toStrictEqual([
    {
      action: 'apply',
      serverID: 'tracker',
      facts: buildServerFacts(row.asked),
      isNewGrant: row.isNewGrant ?? false,
    },
  ]);
});

test.each<{
  title: string;
  inUse: Partial<ServerFacts>;
  asked: Partial<ServerFacts>;
  dropsGrant?: true;
}>([
  { title: 'fewer scopes', inUse: {}, asked: { scope: 'read' }, dropsGrant: true },
  {
    title: 'a narrower range',
    inUse: { privateRange: '10.0.0.0/16' },
    asked: { privateRange: '10.0.1.0/24' },
  },
])('it applies at once an entry with $title', (row) => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'added',
    inUse: buildServerFacts(row.inUse),
    requested: null,
    proposalID: null,
  };

  const steps = planServerStart({ tracker: buildServerFacts(row.asked) }, [held]);

  expect(steps).toStrictEqual([
    {
      action: 'narrow',
      serverID: 'tracker',
      facts: buildServerFacts(row.asked),
      dropsGrant: row.dropsGrant ?? false,
    },
  ]);
});

test('it applies the entry of a server that an open proposal of an earlier release holds, and replaces the proposal', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'held',
    inUse: buildServerFacts(),
    requested: buildServerFacts({ scope: 'read write admin' }),
    proposalID: 'proposal-1',
  };

  const steps = planServerStart({ tracker: buildServerFacts({ scope: 'read admin' }) }, [held]);

  expect(steps).toStrictEqual([
    {
      action: 'apply',
      serverID: 'tracker',
      facts: buildServerFacts({ scope: 'read admin' }),
      isNewGrant: false,
    },
  ]);
});

test('it applies nothing for facts that a declined proposal of an earlier release asked for', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'held',
    inUse: null,
    requested: buildServerFacts(),
    proposalID: null,
  };

  expect(planServerStart({ tracker: buildServerFacts() }, [held])).toStrictEqual([]);
});

test('it applies the entry of a server whose proposal of an earlier release lapsed with no answer', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'held',
    inUse: null,
    requested: buildServerFacts(),
    proposalID: 'proposal-1',
  };

  const steps = planServerStart({ tracker: buildServerFacts() }, [held]);

  expect(steps).toStrictEqual([
    { action: 'apply', serverID: 'tracker', facts: buildServerFacts(), isNewGrant: true },
  ]);
});

test('it applies a server once its entry differs from the declined facts', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'held',
    inUse: null,
    requested: buildServerFacts(),
    proposalID: null,
  };

  const steps = planServerStart({ tracker: buildServerFacts({ scope: 'read' }) }, [held]);

  expect(steps).toStrictEqual([
    {
      action: 'apply',
      serverID: 'tracker',
      facts: buildServerFacts({ scope: 'read' }),
      isNewGrant: true,
    },
  ]);
});

test('it restores a held server whose entry returned to the facts in use', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'held',
    inUse: buildServerFacts(),
    requested: buildServerFacts({ scope: 'read admin' }),
    proposalID: 'proposal-1',
  };

  expect(planServerStart({ tracker: buildServerFacts() }, [held])).toStrictEqual([
    { action: 'restore', serverID: 'tracker' },
  ]);
});

test('it removes a server that left the config, and not one already removed', () => {
  const held: readonly HeldServer[] = [
    {
      serverID: 'tracker',
      state: 'added',
      inUse: buildServerFacts(),
      requested: null,
      proposalID: null,
    },
    { serverID: 'metrics', state: 'removed', inUse: null, requested: null, proposalID: null },
  ];

  expect(planServerStart({}, held)).toStrictEqual([{ action: 'remove', serverID: 'tracker' }]);
});

test('it applies a removed server again when its entry returns', () => {
  const held: HeldServer = {
    serverID: 'tracker',
    state: 'removed',
    inUse: null,
    requested: null,
    proposalID: null,
  };

  const steps = planServerStart({ tracker: buildServerFacts() }, [held]);

  expect(steps).toStrictEqual([
    {
      action: 'apply',
      serverID: 'tracker',
      facts: buildServerFacts(),
      isNewGrant: true,
    },
  ]);
});
