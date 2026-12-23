import { expect, test } from 'bun:test';
import { buildValueForms } from './build-value-forms.ts';
import { scrubText } from './scrub-text.ts';

test('it replaces a form in text with the marker', () => {
  expect(scrubText('failed with fake-value', buildValueForms('fake-value'))).toBe(
    'failed with [secret removed]',
  );
});
