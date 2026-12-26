import { expect, test } from 'bun:test';
import { toToolNames } from './to-tool-names.ts';
import { toolsChanged } from './tools-changed.ts';

test('it names 10 tools and counts the rest', () => {
  const names = Array.from({ length: 13 }, (_, index) => `dig${String(index)}`);
  const words = toolsChanged.formatWords?.({ server: 'orchard', changed: toToolNames(names) });

  expect(words).toEndWith(
    'Changed: dig0, dig1, dig2, dig3, dig4, dig5, dig6, dig7, dig8, dig9 and 3 more.',
  );
});
