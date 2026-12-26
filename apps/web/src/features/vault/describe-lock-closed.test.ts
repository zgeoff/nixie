import { expect, test } from 'bun:test';
import { describeLockClosed } from './describe-lock-closed.ts';

test.each([
  [
    'no-copy',
    'This passkey opens no locked secret yet. Open the Vault page to give it a copy of the key.',
  ],
  ['no-key', 'This passkey can’t open locked secrets in this browser. Use another passkey.'],
  [
    'bad-copy',
    'What nixie holds for this passkey did not open. Use another passkey or the recovery code.',
  ],
] as const)('it says why your passkey opens nothing locked for %s', (why, sentence) => {
  expect(describeLockClosed(why)).toBe(sentence);
});
