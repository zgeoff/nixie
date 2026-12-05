import { expect, test } from 'bun:test';
import { noLogIndex } from '@heynixie/memory/test-utils';
import { startTestAPI } from '../../test-utils/start-test-api';
import { buildRecordErasable } from './build-record-erasable';

async function setupTest() {
  const api = await startTestAPI();

  const removed: number[] = [];

  const erasable = buildRecordErasable(api.context, noLogIndex, (sequence) => {
    removed.push(sequence);

    return Promise.resolve();
  });

  return { erasable, removed };
}

test('it deletes the files of a record when the forget hides it and again when it cleans up', async () => {
  const ctx = await setupTest();

  const target = { kind: 'record', targetID: '41', version: null } as const;

  await ctx.erasable.hide(target);
  await ctx.erasable.cleanIndexes(target);

  expect(ctx.removed).toStrictEqual([41, 41]);
});
