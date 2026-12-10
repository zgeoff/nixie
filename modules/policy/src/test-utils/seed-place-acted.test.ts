import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { seedPlaceActed } from './seed-place-acted';

async function setupTest() {
  const started = await startTestLog();

  return {
    log: started.log,
    context: { log: started.log, definitions: () => ({ snapshotHash: 'snapshot-1' }) },
  };
}

test('it writes the IDs of a site place in the payload of the act record', async () => {
  const ctx = await setupTest();

  await seedPlaceActed(ctx.context, {
    placeID: 'place-1',
    shortID: 'short-1',
    callID: 'call-1',
    tool: 'web.fetch',
    thread: 'conversation',
    isOpen: true,
  });

  const [entry] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['places.acted'] });

  expect([entry?.record.payload, entry?.record.erasable.status]).toStrictEqual([
    { placeID: 'place-1', shortID: 'short-1', callID: 'call-1', tool: 'web.fetch' },
    'none',
  ]);
});

test('it keeps the IDs of any other place in the erasable fields of the act record', async () => {
  const ctx = await setupTest();

  await seedPlaceActed(ctx.context, {
    placeID: 'place-2',
    shortID: 'short-2',
    callID: 'call-2',
    tool: 'mail.send',
    thread: 'conversation',
    isOpen: false,
  });

  const [entry] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['places.acted'] });

  expect([entry?.record.payload, entry?.record.erasable]).toStrictEqual([
    { callID: 'call-2', tool: 'mail.send' },
    { status: 'readable', fields: { placeID: 'place-2', shortID: 'short-2' } },
  ]);
});
