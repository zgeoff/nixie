import { SendRefusedError } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { inputPayload } from '../record/input-payload.ts';
import { readKeptWords } from '../state/read-kept-words.ts';
import { readSession } from '../state/read-session.ts';
import type { CodingScope } from '../types.ts';
import type { InputIntent } from './input-intent.ts';

// The text to send. It is refused when the session ended, or nixie let go of it, while the send
// waited.
export async function readInputText(
  context: Pick<AttemptContext<CodingScope>, 'read'>,
  intent: Pick<InputIntent, 'codingID' | 'wordsID'>,
): Promise<string> {
  const kept = await context.read(async (tx) => ({
    session: await readSession(tx, intent.codingID),
    words: await readKeptWords(tx, intent.wordsID, inputPayload),
  }));

  if (kept.session?.is_followed !== 1 || kept.words === null) {
    throw new SendRefusedError('nixie no longer follows the coding session.', {
      changed: 'nothing',
    });
  }

  return kept.words.text;
}
