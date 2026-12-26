import { expect, test } from 'bun:test';
import { formatLinkMark } from '@heynixie/page-text';
import { renderLinkAddresses } from './render-link-addresses.ts';

test('it puts the address of each link beside its words', () => {
  const words = renderLinkAddresses({
    text: `The shed ${formatLinkMark(0)} and the ladder ${formatLinkMark(1)}, or the shed ${formatLinkMark(0)}.`,
    links: ['https://shed.example/', 'https://ladder.example/a?b=1'],
  });

  expect(words).toBe(
    'The shed (https://shed.example/) and the ladder (https://ladder.example/a?b=1), or the shed (https://shed.example/).',
  );
});

test('it leaves a text with no link as it is', () => {
  const words = renderLinkAddresses({ text: 'Is the ladder free?', links: [] });

  expect(words).toBe('Is the ladder free?');
});
