import { expect, test } from 'bun:test';
import { buildValueForms } from './build-value-forms.ts';
import { scrubText } from './scrub-text.ts';

test('it replaces a form in text with the marker', () => {
  expect(scrubText('failed with fake-value', buildValueForms('fake-value'))).toBe(
    'failed with [secret removed]',
  );
});

test('it leaves a text that holds no value as it was, half of a character pair included', () => {
  const text = `leeks ${String.fromCodePoint(0xd8_3c)}`;

  expect(scrubText(text, buildValueForms('fake-value'))).toBe(text);
});
