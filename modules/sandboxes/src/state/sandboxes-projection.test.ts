import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { SANDBOX_KINDS } from '../constants.ts';
import { SANDBOXES_MIGRATIONS } from '../schema/sandboxes-migrations.ts';
import type { SandboxesTables } from '../types.ts';
import { SANDBOXES_PROJECTION } from './sandboxes-projection.ts';

test('it keeps a ready sandbox in the cleanup inventory after forgetting and rebuilding', async () => {
  const ctx = await createProjectionStore({
    owner: buildOwner<SandboxesTables>('sandboxes', SANDBOXES_MIGRATIONS),
    projection: SANDBOXES_PROJECTION,
    readRows: (db) =>
      db.selectFrom('sandboxes_sandboxes').select(['sandbox_id', 'state']).execute(),
  });

  const subject = { type: 'sandboxes.sandbox', id: 'box-1' };

  const spec = JSON.stringify({
    image: 'studio',
    limits: { vcpus: 1, memoryMiB: 64, diskMiB: 64 },
    network: 'none',
  });

  await ctx.append(
    {
      kind: SANDBOX_KINDS.began,
      subject,
      clear: { kind: 'studio', key: 'work', spec, matters: true },
    },
    1000,
  );

  await ctx.append({ kind: SANDBOX_KINDS.ready, subject, clear: { replaces: null } }, 1100);
  await ctx.erase({ subject });

  const kept = [{ sandbox_id: subject.id, state: 'ready' }] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
