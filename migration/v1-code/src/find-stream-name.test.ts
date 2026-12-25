import { expect, test } from 'bun:test';
import { findStreamName } from './find-stream-name.ts';

test.each<[string, string, 'stdout' | 'stderr' | null]>([
  ['the kept stdout', 'p4r6t8w2ya', 'stdout'],
  ['the kept stderr', 'n2b4v6c8xz', 'stderr'],
  ['a file that the program wrote', 'k3x9m2p7qa', null],
  ['a file that the result never names', 'z9z9z9z9zz', null],
])('it names the stream of %s', (_name, fileID, expected) => {
  const fields = {
    result: {
      stdout: { text: 'pea', bytes: 40_000, file: 'p4r6t8w2ya' },
      stderr: { text: '', bytes: 50_000, file: 'n2b4v6c8xz' },
      files: [{ file: 'k3x9m2p7qa', path: 'out/stdout' }],
    },
  };

  expect(findStreamName(fields, fileID)).toBe(expected);
});

test('it finds a stream in a result inside a list', () => {
  const fields = [null, 'x', { stdout: { file: 'p4r6t8w2ya' } }];

  expect(findStreamName(fields, 'p4r6t8w2ya')).toBe('stdout');
});
