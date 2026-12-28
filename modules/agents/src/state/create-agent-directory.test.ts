import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createAgentDirectory } from './create-agent-directory.ts';
import { createAgentVersions } from './create-agent-versions.ts';
import { IDENTITY_MIGRATION } from './identity-migration.ts';
import { identityProjection } from './identity-projection.ts';
import type { AgentsTables } from './types.ts';

async function setupTest() {
  const log = await createProjectionStore({
    owner: buildOwner<AgentsTables>('agents', [
      ...createAgentVersions().migrations,
      IDENTITY_MIGRATION,
    ]),
    projection: identityProjection,
    readRows: (db) => db.selectFrom('agents_identities').selectAll().execute(),
  });

  return { log, directory: createAgentDirectory() };
}

// The replay gives an erased event to forget alone.
test('it keeps the actor of an agent whose registration is erased, under a plain label', async () => {
  const ctx = await setupTest();

  const written = await ctx.log.append(
    {
      kind: 'agents.agent-written',
      subject: { type: 'agents.agent', id: 'agent-1' },
      clear: { actorID: 'actor-1', isOriginal: false, clonedFrom: null },
    },
    1_800_000_000_000,
  );

  ctx.directory.projection.forget(written);

  expect(ctx.directory.findActor('actor-1')).toStrictEqual({
    state: 'active',
    actor: { id: 'actor-1', label: 'an agent' },
    lifetime: { type: 'agents.agent', id: 'agent-1' },
  });
});
