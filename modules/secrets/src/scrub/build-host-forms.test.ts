import { expect, test } from 'bun:test';
import { buildHostForms } from './build-host-forms.ts';
import { buildValueForms } from './build-value-forms.ts';
import { scrubText } from './scrub-text.ts';

test.each([
  { value: 'Marrowfat-Kept-7', host: 'marrowfat-kept-7.pages.test' },
  { value: 'CRÈME-Brûlée-7', host: 'crème-brûlée-7.pages.test' },
  { value: '\u{FF2D}arrowfat-kept-7', host: 'marrowfat-kept-7.pages.test' },
])('it finds $value in the host $host', (row) => {
  const forms = buildHostForms(row.value, buildValueForms(row.value));

  expect(scrubText(row.host, forms)).toBe('[secret removed].pages.test');
});

test('it finds nothing in a host that holds no form of the value', () => {
  const forms = buildHostForms('Marrowfat-Kept-7', buildValueForms('Marrowfat-Kept-7'));

  expect(scrubText('marrowfat.pages.test', forms)).toBe('marrowfat.pages.test');
});
