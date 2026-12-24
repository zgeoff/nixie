import { expect, test } from 'bun:test';
import { pickFileKind } from './pick-file-kind.ts';

test.each([
  ['pond.png', 'image/png', 'picture'],
  ['IMG_0042.heic', '', 'picture'],
  ['IMG_0042.HEIF', '', 'picture'],
  ['frogs.mp3', 'audio/mpeg', 'recording'],
  ['frogs.m4a', '', 'recording'],
  ['frogs.mp4', 'video/mp4', 'recording'],
  ['seeds.pdf', 'application/pdf', null],
  ['notes', '', null],
] as const)('it takes %s with the type %p for %p', (name, type, kind) => {
  expect(pickFileKind({ name, type })).toBe(kind);
});
