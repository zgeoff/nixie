import { expect, test } from 'bun:test';
import { collectImportedLinks } from './collect-imported-links.ts';

test('it collects the copied events and the context of an imported event', () => {
  const links = collectImportedLinks({
    origin: 'imported',
    references: [
      { role: 'copied-from', target: { type: 'event', id: 'e-lantern' } },
      { role: 'copies', target: { type: 'conversation.message', id: 'm-kettle' } },
      { role: 'copied-from', target: { type: 'event', id: 'e-trellis' } },
      { role: 'context', target: { type: 'conversation.context', id: 'porch' } },
    ],
  });

  expect(links).toStrictEqual({ copiedFrom: ['e-lantern', 'e-trellis'], contextID: 'porch' });
});

test('it ignores the same references on a native event', () => {
  const links = collectImportedLinks({
    origin: 'native',
    references: [
      { role: 'copied-from', target: { type: 'event', id: 'e-lantern' } },
      { role: 'context', target: { type: 'conversation.context', id: 'porch' } },
    ],
  });

  expect(links).toStrictEqual({ copiedFrom: [], contextID: null });
});

test.each([
  [
    'a copied-from of another target type',
    { role: 'copied-from', target: { type: 'note', id: 'n-1' } },
  ],
  [
    'a context of another target type',
    { role: 'context', target: { type: 'thread', id: 'porch' } },
  ],
])('it ignores %s', (_label, reference) => {
  expect(collectImportedLinks({ origin: 'imported', references: [reference] })).toStrictEqual({
    copiedFrom: [],
    contextID: null,
  });
});
