import type { ContractInputs } from '@heynixie/contract';
import type { KeyAnswer } from '../lock/open-entry-key';

type RevealInput = ContractInputs['vault']['reveal'];

type Assertion = NonNullable<RevealInput['passkey']>;

// What a call brings to open a locked entry's key, beside the assertion that the server verified for
// a check on that entry. Without an assertion the key fields count for nothing, so a call that a
// passkey window let through opens no key.
export function readKeyAnswer(
  assertion: Assertion | undefined,
  fields: Pick<RevealInput, 'prf' | 'entryKey'>,
): KeyAnswer | undefined {
  if (assertion === undefined) {
    return undefined;
  }

  return {
    credentialID: assertion.id,
    ...(fields.prf === undefined ? {} : { prf: fields.prf }),
    ...(fields.entryKey === undefined ? {} : { entryKey: fields.entryKey }),
  };
}
