import type { Log } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeLinkNumbers } from '../web/write-link-numbers';

export interface WebFetchLinksSeed {
  readonly sessionKey: string;
  readonly thread: string;
  readonly urls: readonly string[];
}

export async function seedWebFetchLinks(
  log: Pick<Log, 'writer'>,
  seed: WebFetchLinksSeed,
): Promise<void> {
  await withWriteTransaction(log.writer, (tx) => writeLinkNumbers(tx, seed));
}
