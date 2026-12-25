import { expect, test } from 'bun:test';
import { buildPreparedRun } from './build-prepared-run.ts';

test.each([
  ['a stream past 32 KiB within the exec cap', 40_000, false],
  ['a stream the exec cap cut at 1 MiB', 5_000_000, true],
])('it shows the first 32 KiB of %s, and keeps the rest as a file', (_case, totalBytes, isCut) => {
  const kept = new Uint8Array(Math.min(totalBytes, 1_048_576)).fill(97);

  const prepared = buildPreparedRun({
    exit: {
      code: 0,
      signal: null,
      stdout: { bytes: kept, totalBytes, isCut },
      stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
    },
    didStop: false,
    durationMs: 2449,
    before: { kind: 'unsupported' },
    after: { kind: 'unsupported' },
    listed: [],
    filesLeftOut: 2,
    isListingCut: false,
    copied: [],
  });

  expect(prepared).toMatchObject({
    kind: 'ran',
    stdout: { text: 'a'.repeat(32_768), bytes: totalBytes, isCut },
    stderr: { text: '', bytes: 0, isCut: false },
    filesLeftOut: 2,
    seconds: 2.4,
    written: [{ path: '.stdout', mediaType: 'text/plain', content: kept, stream: 'stdout' }],
  });
});
