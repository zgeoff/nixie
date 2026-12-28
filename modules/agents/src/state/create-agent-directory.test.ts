import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createAgentDirectory } from './create-agent-directory.ts';
import { createAgentVersions } from './create-agent-versions.ts';
import { IDENTITY_MIGRATION } from './identity-migration.ts';
import { identityProjection } from './identity-projection.ts';
import { LIFETIME_MIGRATION } from './lifetime-migration.ts';
import type { AgentsTables } from './types.ts';

async function setupTest() {
  const log = await createProjectionStore({
    owner: buildOwner<AgentsTables>('agents', [
      ...createAgentVersions().migrations,
      IDENTITY_MIGRATION,
      LIFETIME_MIGRATION,
    ]),
    projection: identityProjection,
    readRows: (db) => db.selectFrom('agents_identities').selectAll().execute(),
  });

  return { log, directory: createAgentDirectory() };
}

// The replay gives an erased event to forget alone.
test('it keeps the actor of a forgotten agent, retired under a plain label', async () => {
  const ctx = await setupTest();

  const written = await ctx.log.append(
    {
      kind: 'agents.agent-written',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { actorID: 'actor-1', isOriginal: false, clonedFrom: null, lifetimeID: 'lifetime-1' },
    },
    1_800_000_000_000,
  );

  ctx.directory.projection.forget(written);

  expect(ctx.directory.findActor('actor-1')).toStrictEqual({
    state: 'retired',
    actor: { id: 'actor-1', label: 'an agent' },
  });
});

// A forget replays the older events of the agent after the newer ones have applied.
test('it keeps a restored agent active when an older retirement arrives again', async () => {
  const ctx = await setupTest();

  const written = await ctx.log.append(
    {
      kind: 'agents.agent-written',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { actorID: 'actor-1', isOriginal: false, clonedFrom: null, lifetimeID: 'lifetime-1' },
    },
    1_800_000_000_000,
  );

  const restored = await ctx.log.append(
    {
      kind: 'agents.agent-restored',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { lifetimeID: 'lifetime-2' },
    },
    1_800_000_002_000,
  );

  const body = {
    name: 'Slate',
    persona: null,
    instructions: null,
    model: null,
    sharedMemory: false,
    operations: [],
  };

  ctx.directory.projection.apply({ ...written, data: { body } });
  ctx.directory.projection.apply({ ...restored, data: {} });
  ctx.directory.projection.apply({ ...written, data: {}, kind: 'agents.agent-retired' });

  expect(ctx.directory.findActor('actor-1')).toStrictEqual({
    state: 'active',
    actor: { id: 'actor-1', label: 'Slate' },
    lifetime: { type: 'agents.lifetime', id: 'lifetime-2' },
  });
});
