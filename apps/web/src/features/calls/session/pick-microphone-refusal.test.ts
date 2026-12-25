import { expect, test } from 'bun:test';
import { pickMicrophoneRefusal } from './pick-microphone-refusal.ts';

test.each([
  [
    'NotAllowedError',
    'nixie cannot use the microphone. Allow it for this site in the browser settings, then try again.',
  ],
  [
    'SecurityError',
    'nixie cannot use the microphone. Allow it for this site in the browser settings, then try again.',
  ],
  ['NotFoundError', 'This device has no microphone. Plug one in and try again.'],
  ['AbortError', 'The microphone did not open. Try again.'],
])('it says what to do after a %s', (name, text) => {
  expect(pickMicrophoneRefusal(new DOMException('refused', name))).toBe(text);
});

test('it reads a value that is no error as a microphone that did not open', () => {
  expect(pickMicrophoneRefusal('no')).toBe('The microphone did not open. Try again.');
});
