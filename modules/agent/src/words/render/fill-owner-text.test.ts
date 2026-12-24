import { expect, test } from 'bun:test';
import { fillOwnerText } from './fill-owner-text.ts';

test('it puts the configured name in the text, with a capital at the start of a sentence', () => {
  const text = fillOwnerText(
    '{{ owner.nameAtSentenceStart }} waters at dusk. Ask {{ owner.name }} first.',
    'your human',
  );

  expect(text).toBe('Your human waters at dusk. Ask your human first.');
});
