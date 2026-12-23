import invariant from 'tiny-invariant';
import { parseUnsentMessage } from '../../../system/unsent/parse-unsent-message.ts';
import type { UnsentEntry } from '../../../system/unsent/types.ts';

// A message you wrote that is on its way to nixie, with the words of a mock message.
export function buildMockUnsentEntry(
  clientActionID: string,
  overrides: Partial<Pick<UnsentEntry, 'state' | 'value'>> = {},
): UnsentEntry {
  const message = parseUnsentMessage(
    JSON.stringify({
      clientActionID,
      operation: 'conversation.post',
      text: 'Hello',
      writtenAtMs: 1_700_000_000_000,
    }),
  );

  invariant(message !== null, 'the message parses');

  return { message, state: 'sending', isFromOtherSession: false, isStored: true, ...overrides };
}
