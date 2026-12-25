import { expect, test } from 'bun:test';
import { renderPlainLinks } from './render-plain-links.ts';

test('it writes the address of each link, and takes a tag that the mail wrote', () => {
  const shown = renderPlainLinks({
    text: 'Reset \u{E000}0\u{E001} or [L1 · bank.example]',
    links: ['https://a.example/reset'],
  });

  expect(shown).toBe('Reset <https://a.example/reset> or (L1 · bank.example]');
});
