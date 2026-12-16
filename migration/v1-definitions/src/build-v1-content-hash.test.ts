import { expect, test } from 'bun:test';
import { buildV1ContentHash } from './build-v1-content-hash.ts';

test('#buildV1ContentHash hashes the files in path order, as v1 did', () => {
  const files = new Map([
    ['persona.md', new TextEncoder().encode('# Persona\n')],
    ['nixie.yaml', new TextEncoder().encode('format: 4\n')],
  ]);

  expect(buildV1ContentHash(files)).toBe(
    '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
  );
});

test('#buildV1ContentHash hashes a file with CRLF line endings as its LF text', () => {
  const files = new Map([
    ['persona.md', new TextEncoder().encode('# Persona\r\n')],
    ['nixie.yaml', new TextEncoder().encode('format: 4\r\n')],
  ]);

  expect(buildV1ContentHash(files)).toBe(
    '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
  );
});

test('#buildV1ContentHash hashes no files as the bare header', () => {
  expect(buildV1ContentHash(new Map())).toBe(
    '86a17a94e2d0e243516b49c2570850f40fbccbc82171beccad12f364c667059e',
  );
});
