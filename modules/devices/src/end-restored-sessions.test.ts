import { expect, test } from 'bun:test';
import type { ActionResult } from '@heynixie/kernel';
import { endRestoredSessions } from './end-restored-sessions.ts';

function setupTest() {
  const keys: string[] = [];

  return {
    keys,
    end: (restoredFrom: string | null, kind: ActionResult['kind']) =>
      endRestoredSessions({
        restoredFrom,
        signOutAll: (once) => {
          keys.push(once);

          return Promise.resolve({ kind });
        },
      }),
  };
}

test('it signs nobody out of a store that no restore put in place', async () => {
  const ctx = setupTest();

  const ended = await ctx.end(null, 'done');

  expect({ ended, keys: ctx.keys }).toStrictEqual({ ended: { kind: 'ended' }, keys: [] });
});

test('it signs every device out under the ID of the restored copy', async () => {
  const ctx = setupTest();

  const ended = await ctx.end('copy-41', 'done');

  expect({ ended, keys: ctx.keys }).toStrictEqual({
    ended: { kind: 'ended' },
    keys: ['restored/copy-41'],
  });
});

test.each(['denied', 'asked', 'stopped', 'failed'] as const)(
  'it refuses when the sign-out ends %s',
  async (kind) => {
    const ctx = setupTest();

    const ended = await ctx.end('copy-41', kind);

    expect(ended).toStrictEqual({
      kind: 'refused',
      reason: 'sessions',
      detail: expect.stringContaining(`signing every device out ended ${kind}`),
    });
  },
);
