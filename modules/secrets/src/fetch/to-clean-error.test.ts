import { expect, test } from 'bun:test';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import { toCleanError } from './to-clean-error.ts';

test('it scrubs a secret from a message that quotes a header, with each byte as one character', () => {
  const quoted = Buffer.from('grün-garden-key').toString('latin1');
  const error = toCleanError(new Error(`bad header ${quoted}`), buildValueForms('grün-garden-key'));

  expect(error.message).toBe('bad header [secret removed]');
});
