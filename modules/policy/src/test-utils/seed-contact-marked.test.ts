import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { placesProjection } from '../place/places-projection';
import { readPlaces } from '../place/read-places';
import { seedContactMarked, seedContactUnmarked } from './seed-contact-marked';

async function setupTest() {
  const started = await startTestLog();

  const log = { ...started.log, projections: [...started.log.projections, placesProjection] };

  return { context: { log, definitions: () => ({ snapshotHash: 'snapshot-1' }) } };
}

test('it writes a marking record that the directory reads as a place marked known', async () => {
  const ctx = await setupTest();

  const contactID = await seedContactMarked(ctx.context, {
    destination: 'sam@example.org',
    name: 'Sam',
  });

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['policy.contact_marked_known'],
  });

  const places = await readPlaces(ctx.context.log);

  expect({ count: records.length, places }).toMatchObject({
    count: 1,
    places: [{ placeID: contactID, mark: 'known', name: 'Sam' }],
  });
});

test('it writes an unmarking record that removes the place', async () => {
  const ctx = await setupTest();

  const contactID = await seedContactMarked(ctx.context, {
    destination: 'sam@example.org',
    name: null,
  });

  await seedContactUnmarked(ctx.context, contactID);

  const places = await readPlaces(ctx.context.log);

  expect(places).toStrictEqual([]);
});
