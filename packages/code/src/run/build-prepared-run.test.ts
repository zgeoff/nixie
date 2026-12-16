import { expect, test } from 'bun:test';
import { buildPreparedRun } from './build-prepared-run.ts';

test.each([
  [
    'a stream past 32 KiB within the exec cap',
    40_000,
    false,
    '[cut at 32 KiB: the file .stdout holds the whole stream]',
  ],
  [
    'a stream the exec cap cut at 1 MiB',
    5_000_000,
    true,
    '[cut at 32 KiB: the file .stdout holds the first 1 MiB of the stream]',
  ],
])('it says what the stream file holds for %s', (_case, totalBytes, isCut, marker) => {
  const kept = new Uint8Array(Math.min(totalBytes, 1_048_576)).fill(97);

  const empty = { bytes: new Uint8Array(0), totalBytes: 0, isCut: false };

  const prepared = buildPreparedRun('conversation', [], {
    exit: {
      code: 0,
      signal: null,
      stdout: { bytes: kept, totalBytes, isCut },
      stderr: empty,
      durationMs: 5,
    },
    didStop: false,
    before: { kind: 'unsupported' },
    after: { kind: 'unsupported' },
    listed: [],
    isListingCut: false,
    copied: [],
  });

  expect(prepared).toMatchObject({
    kind: 'ran',
    stdout: `${'a'.repeat(32_768)}\n${marker}`,
    written: [{ path: '.stdout', mediaType: 'text/plain', content: kept }],
  });
});
