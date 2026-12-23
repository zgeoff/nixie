import { expect, test } from 'bun:test';
import { pickVersionKind } from './pick-version-kind.ts';

test.each([
  ['the first version', 1, 1, 'notebook.note-written' as const],
  ['a later version', 2, 1, 'notebook.note-edited' as const],
  ['the first version an import kept', 3, 3, 'notebook.note-written' as const],
])('it gives the kind of the event that holds %s', (_name, version, firstVersion, kind) => {
  expect(pickVersionKind(version, firstVersion)).toStrictEqual(kind);
});
