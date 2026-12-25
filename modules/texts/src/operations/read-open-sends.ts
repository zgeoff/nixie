import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { OutgoingText, TextsScope } from '../types.ts';

const words = z.object({ to: z.string(), body: z.string() });

// More than anyone sends in the time that a text may wait.
const LOOKS_BACK = 500;

type OpenSend = Pick<OutgoingText, 'to' | 'body'>;

// The sends of the same words to the same number that began and that nobody has settled.
export async function readOpenSends(
  tx: Pick<ReadTx<TextsScope>, 'readOwnActions'>,
  text: OpenSend,
): Promise<readonly OpenSend[]> {
  const actions = await tx.readOwnActions('texts.send', { limit: LOOKS_BACK });

  return actions
    .filter((action) => action.state === 'sending')
    .flatMap((action) => {
      const input = action.input.kind === 'present' ? action.input.value : null;
      const read = words.safeParse(input);

      return read.success ? [read.data] : [];
    })
    .filter((sent) => sent.to === text.to && sent.body === text.body);
}
