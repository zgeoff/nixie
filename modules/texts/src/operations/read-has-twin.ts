import type { ReadTx } from '@heynixie/kernel';
import type { OutgoingText, TextsScope } from '../types.ts';
import { buildTextDigest } from './build-text-digest.ts';

interface OwnSend extends Pick<OutgoingText, 'to' | 'body'> {
  readonly actionID: string;
}

// Whether another send of the same words to the same number began, and nobody has settled it.
export async function readHasTwin(
  tx: Pick<ReadTx<TextsScope>, 'db' | 'fingerprint'>,
  own: OwnSend,
): Promise<boolean> {
  const twin = await tx.db
    .selectFrom('texts_open_sends')
    .select('send_id')
    .where('digest', '=', buildTextDigest(tx, own))
    .where('action_id', '!=', own.actionID)
    .executeTakeFirst();

  return twin !== undefined;
}
