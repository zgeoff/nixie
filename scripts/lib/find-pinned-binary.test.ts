import { expect, test } from 'bun:test';
import { findPinnedBinary } from './find-pinned-binary.ts';

test('it reads the version, the address and the checksum of the program it names', () => {
  const text = '# the tools of the shed\nspade 1.2.0 https://shed.example.test/spade.bz2 a1b2\n';

  expect(findPinnedBinary(text, 'spade')).toStrictEqual({
    version: '1.2.0',
    url: 'https://shed.example.test/spade.bz2',
    sha256: 'a1b2',
  });
});

test.each([
  ['names no such program', 'rake 2.0.0 https://shed.example.test/rake.bz2 c3d4\n'],
  ['leaves out the checksum', 'spade 1.2.0 https://shed.example.test/spade.bz2\n'],
])('it finds nothing in a file that %s', (_name, text) => {
  expect(findPinnedBinary(text, 'spade')).toBeNull();
});
