import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1MomentSource } from '../read-v1-moment-source.ts';
import { buildV1MomentSQL } from './build-v1-moment-sql.ts';

test('it writes rows that the importer reads back', () => {
  const created = createV1TestSource({
    records: [],
    extraSQL: buildV1MomentSQL({
      moments: [
        {
          momentID: 'moment-1',
          shortID: 'waterplan1',
          thread: 'conversation',
          firstSequence: 2,
          lastSequence: 5,
          state: 'active',
          keptSequence: 6,
        },
      ],
      reflections: [{ reflectionID: 'reflection-1', momentID: 'moment-1' }],
      links: [{ momentID: 'moment-1', itemID: 'memory-1', sequence: 7 }],
    }),
  });

  onTestFinished(() => {
    created.close();
  });

  expect(readV1MomentSource(created.source)).toStrictEqual({
    moments: [
      {
        momentID: 'moment-1',
        shortID: 'waterplan1',
        thread: 'conversation',
        firstSequence: 2,
        lastSequence: 5,
        state: 'active',
      },
    ],
    reflectionMomentIDs: ['moment-1'],
    links: [{ momentID: 'moment-1', itemID: 'memory-1', sequence: 7, isItemThere: true }],
    changes: [],
    stretches: [],
  });
});
