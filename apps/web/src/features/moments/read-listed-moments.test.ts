import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readListedMoments } from './read-listed-moments.ts';
import { buildMockMomentSummary } from './test-utils/build-mock-moment-summary.ts';

test('it lists every moment of a thread, page after page', async () => {
  const stub = buildStubNixie({});
  const newest = buildMockMomentSummary({ momentID: 'moment-2' });
  const oldest = buildMockMomentSummary({ momentID: 'moment-1' });

  const pages = [
    { moments: [newest], next: 'older', isMeaningReady: true },
    { moments: [oldest], next: null, isMeaningReady: true },
  ];

  stub.updateValueByInput(
    'moments.find',
    () => pages.shift() ?? { moments: [], next: null, isMeaningReady: true },
  );

  const listed = await readListedMoments((name, input) => runRead(stub.nixie, name, input), {
    threadID: 'plan',
  });

  expect(listed).toStrictEqual([newest, oldest]);

  expect(stub.calls.map((call) => call.input)).toStrictEqual([
    { threadID: 'plan', includeRetired: true, limit: 50 },
    { threadID: 'plan', includeRetired: true, limit: 50, after: 'older' },
  ]);
});
