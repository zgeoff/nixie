import { expect, test } from 'bun:test';
import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { buildPageText } from './build-page-text.ts';

test('it tidies the blank space between words and lines', () => {
  expect(buildPageText('  one\t two \n \n\n\n three ', 100)).toBe('one two\n\nthree');
});

test('it leaves half a control out of a text that it cuts', () => {
  const text = `one${CONTROL_OPEN}E1${CONTROL_CLOSE} two${CONTROL_OPEN}E2${CONTROL_CLOSE}`;

  expect([buildPageText(text, 14), buildPageText(text, 9)]).toStrictEqual([
    `one${CONTROL_OPEN}E1${CONTROL_CLOSE} two`,
    `one${CONTROL_OPEN}E1${CONTROL_CLOSE} t`,
  ]);
});
