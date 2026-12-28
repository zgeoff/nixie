import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createAgentVersions } from './create-agent-versions.ts';
import { IDENTITY_MIGRATION } from './identity-migration.ts';
import { identityProjection } from './identity-projection.ts';
import { LIFETIME_MIGRATION } from './lifetime-migration.ts';
import type { AgentsTables } from './types.ts';

function setupTest() {
  return createProjectionStore({
    owner: buildOwner<AgentsTables>('agents', [
      ...createAgentVersions().migrations,
      IDENTITY_MIGRATION,
      LIFETIME_MIGRATION,
    ]),
    projection: identityProjection,
    readRows: (db) => db.selectFrom('agents_identities').selectAll().execute(),
  });
}

test('it keeps the actor of an agent whose words are erased, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const written = await ctx.append(
    {
      kind: 'agents.agent-written',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: {
        actorID: 'actor-1',
        isOriginal: false,
        clonedFrom: 'agent-0',
        lifetimeID: 'lifetime-1',
      },
      payload: { body: { name: 'Slate' } },
    },
    1_800_000_000_000,
  );

  await ctx.erase({ subject: { type: 'agents.agent', id: 'agent-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    agent_id: 'agent-1',
    actor_id: 'actor-1',
    is_original: 0,
    created_seq: written.seq,
    lifetime_id: 'lifetime-1',
    lifetime_seq: written.seq,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});

test('it keeps the lifetime of the newest restore, live and after a rebuild over erased words', async () => {
  const ctx = await setupTest();

  const written = await ctx.append(
    {
      kind: 'agents.agent-written',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { actorID: 'actor-1', isOriginal: false, clonedFrom: null, lifetimeID: 'lifetime-1' },
      payload: { body: { name: 'Slate' } },
    },
    1_800_000_000_000,
  );

  await ctx.append(
    {
      kind: 'agents.agent-restored',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { lifetimeID: 'lifetime-2' },
    },
    1_800_000_001_000,
  );

  const restored = await ctx.append(
    {
      kind: 'agents.agent-restored',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { lifetimeID: 'lifetime-3' },
    },
    1_800_000_002_000,
  );

  await ctx.erase({ subject: { type: 'agents.agent', id: 'agent-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  const row = {
    agent_id: 'agent-1',
    actor_id: 'actor-1',
    is_original: 0,
    created_seq: written.seq,
    lifetime_id: 'lifetime-3',
    lifetime_seq: restored.seq,
  };

  expect(rows).toStrictEqual({ live: [row], rebuilt: [row] });
});
