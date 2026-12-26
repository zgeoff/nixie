import { expect, test } from 'bun:test';
import { isModelText } from './is-model-text.ts';

test.each([
  ['takes what a thread said', { isFromThread: true, text: 'The figs are **ripe**.' }, true],
  ['refuses what a feature said', { isFromThread: false, text: 'The figs are **ripe**.' }, false],
  [
    'refuses what a thread quotes from outside',
    {
      isFromThread: true,
      text: 'It failed:\n<tool-result source="untrusted" fence="3f9a">\nfig\n</tool-result fence="3f9a">',
    },
    false,
  ],
  [
    'refuses a quote from outside that was cut before its end',
    { isFromThread: true, text: 'It failed:\n<tool-result source="untrusted" fence="3f9a">\nfi' },
    false,
  ],
] as const)('it %s', (_title, said, expected) => {
  expect(isModelText(said)).toBe(expected);
});
