import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import {
  readTestProjectionDrift,
  removeTestRecordKey,
  startTestLog,
} from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { placesProjection } from './places-projection';
import { readPlaces } from './read-places';
import { writePlaceAdded } from './write-place-added';
import { writePlaceChanged } from './write-place-changed';
import { writePlaceRemoved } from './write-place-removed';

async function setupTest() {
  const started = await startTestLog();

  const log = {
    ...started.log,
    projections: [...started.log.projections, placesProjection],
  };

  return {
    log,
    context: {
      log,
      clock: started.clock,
      definitions: () => ({ snapshotHash: 'snapshot-1' }),
      runInForce: () => Promise.resolve(),
    },
  };
}

test('it gives the same rows and changes after a rebuild for the levels that an older release stored', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'places.added',
      definitions: { snapshotHash: 'snapshot-1' },
      payload: {
        placeID: 'place-act',
        shortID: 'k3p9m2x7qa',
        kind: 'site',
        trust: 'act',
        addedBy: 'you',
        domain: 'tickets.example.com',
        subdomains: false,
      },
    },
    {
      kind: 'places.added',
      definitions: { snapshotHash: 'snapshot-1' },
      payload: {
        placeID: 'place-blocked',
        shortID: 'm2x7qak3p9',
        kind: 'site',
        trust: 'blocked',
        addedBy: 'you',
        domain: 'evil.example',
        subdomains: false,
      },
    },
  ]);

  const drift = await readTestProjectionDrift(ctx.log);
  const places = await readPlaces(ctx.log);

  expect({ drift, marks: places.map((place) => [place.placeID, place.mark]) }).toStrictEqual({
    drift: [],
    marks: [
      ['place-act', 'known'],
      ['place-blocked', null],
    ],
  });
});

test('it writes the mark of an entry that a record of the marks sets', async () => {
  const ctx = await setupTest();

  const added = await writePlaceAdded(ctx.context, {
    key: { kind: 'address', address: 'robin@example.org' },
    mark: 'known',
    name: null,
    addedBy: 'you',
  });

  invariant(added.status === 'added');

  await writePlaceChanged(ctx.context, { placeID: added.placeID, mark: null });

  const places = await readPlaces(ctx.log);

  expect(places.map((place) => place.mark)).toStrictEqual([null]);
});

test('it gives the same rows after a rebuild once the removal of an address place is forgotten', async () => {
  const ctx = await setupTest();

  const added = await writePlaceAdded(ctx.context, {
    key: { kind: 'address', address: 'robin@example.org' },
    mark: 'self',
    name: null,
    addedBy: 'you',
  });

  invariant(added.status === 'added');

  await writePlaceRemoved(ctx.context, added.placeID);

  const [removal] = await readRecords(ctx.log, { afterSequence: 0, kinds: ['places.removed'] });

  invariant(removal);

  await removeTestRecordKey(ctx.log, removal.record.sequence);

  const drift = await readTestProjectionDrift(ctx.log);

  expect(drift).toStrictEqual([]);
});
