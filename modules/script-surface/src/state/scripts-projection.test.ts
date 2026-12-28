import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { SCRIPT_KINDS } from '../constants.ts';
import { SCRIPTS_MIGRATIONS } from '../schema/scripts-migrations.ts';
import type { ScriptsTables } from '../types.ts';
import { SCRIPTS_PROJECTION } from './scripts-projection.ts';

test('it keeps the place of a missing answer and a finished script closed after a rebuild', async () => {
  const ctx = await createProjectionStore({
    owner: buildOwner<ScriptsTables>('scripts', SCRIPTS_MIGRATIONS),
    projection: SCRIPTS_PROJECTION,
    readRows: (db) =>
      db
        .selectFrom('scripts_scripts')
        .leftJoin('scripts_heard', 'scripts_scripts.script_id', 'scripts_heard.script_id')
        .select(['state', 'is_told', 'place'])
        .execute(),
  });

  const subject = { type: 'scripts.script', id: 'script-1' };
  const outcome = { type: 'scripts.outcome', id: 'result-1' };

  await ctx.append(
    {
      kind: SCRIPT_KINDS.started,
      subject,
      clear: {
        actionID: 'action-1',
        starterID: 'thread-1',
        startedAtMs: 1000,
        cause: [],
      },
      payload: { code: 'return 1' },
    },
    1000,
  );

  const heard = await ctx.append(
    {
      kind: SCRIPT_KINDS.heard,
      subject,
      clear: { place: 1, operation: 'desk.read', count: 1, kind: 'done', actionID: 'action-2' },
      payload: { answer: { ok: true, value: 1 } },
    },
    1100,
  );

  await ctx.append(
    {
      kind: SCRIPT_KINDS.reported,
      subject: outcome,
      clear: { scriptID: subject.id, state: 'returned', isTold: true },
      payload: { result: 1, actions: [], pictures: [] },
    },
    1200,
  );

  await ctx.erase({ eventID: heard.eventID });
  await ctx.erase({ subject: outcome });

  const kept = [{ state: 'returned', is_told: 1, place: 1 }] as const;

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({ live: kept, rebuilt: kept });
});
