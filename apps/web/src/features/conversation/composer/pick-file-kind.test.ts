import { expect, test } from 'bun:test';
import { pickFileKind } from './pick-file-kind.ts';

test.each([
  ['pond.png', 'image/png', 'picture'],
  ['IMG_0042.heic', '', 'picture'],
  ['IMG_0042.HEIF', '', 'picture'],
  ['frogs.mp3', 'audio/mpeg', 'recording'],
  ['frogs.mp4', 'video/mp4', 'file'],
  ['seeds.pdf', 'application/pdf', 'file'],
  ['banner.svg', 'image/svg+xml', 'file'],
  ['notes', '', 'file'],
] as const)('it takes %s with the type %p for %p', (name, type, kind) => {
  expect(pickFileKind({ name, type })).toBe(kind);
});
