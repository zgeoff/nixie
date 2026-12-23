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

test('it finds a value in Greek capitals in a host, which spells its last letter in its own way', () => {
  const forms = buildHostForms('ΜΙΚΡΌΣ-ΚΉΠΟΣ', buildValueForms('ΜΙΚΡΌΣ-ΚΉΠΟΣ'));

  expect(scrubText('μικρόσ-κήποσ.pages.test', forms)).toBe('[secret removed].pages.test');
});

test('it finds nothing in a host that holds only what a value has before a slash', () => {
  const value = 'café-orchard-extra/receipt';
  const forms = buildHostForms(value, buildValueForms(value));

  expect(scrubText('café-orchard-extra.test', forms)).toBe('café-orchard-extra.test');
});

test('it finds nothing in a host that holds no form of the value', () => {
  const forms = buildHostForms('Marrowfat-Kept-7', buildValueForms('Marrowfat-Kept-7'));

  expect(scrubText('marrowfat.pages.test', forms)).toBe('marrowfat.pages.test');
});
