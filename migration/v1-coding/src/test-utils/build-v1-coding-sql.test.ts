import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1CodingSource } from '../read-v1-coding-source.ts';
import { buildV1CodingSQL } from './build-v1-coding-sql.ts';

test('it fills the tables that the import reads, with a started session at work as the default', async () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1CodingSQL({
      sessions: [{ taskID: 'task-gate', sessionID: 'gate' }],
      shortIDs: { gate: 's2gate' },
      cursor: '7',
      startCursors: ['3'],
    }),
  });

  onTestFinished(() => {
    v1.close();
  });

  const read = await readV1CodingSource(v1.source);

  expect(read).toStrictEqual({
    bindings: [
      {
        taskID: 'task-gate',
        adapter: 'yard',
        sessionID: 'gate',
        origin: 'started',
        fromCursor: '0',
        unboundAtMs: null,
        taskState: 'waiting',
        readCursor: 1000,
        wasStopped: false,
      },
    ],
    names: [{ shortID: 's2gate', adapter: 'yard', sessionID: 'gate' }],
    startCursorCount: 1,
    cursors: new Map([['yard', '7']]),
    records: [],
  });
});
