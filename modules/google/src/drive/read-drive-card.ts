import { readRecordAttachments } from '@heynixie/log/records';
import type { Log } from '@heynixie/log/records';
import { parseCardAttachment } from '../gmail/gmail-card';
import type { GmailCard } from '../gmail/gmail-card';

export async function readDriveCard(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  callSequence: number,
): Promise<GmailCard | null> {
  const attachments = await readRecordAttachments(log, [callSequence]);

  const stored = attachments.get(callSequence);
  const bytes = stored?.status === 'readable' ? stored.attachments[0] : undefined;

  return bytes === undefined ? null : parseCardAttachment(bytes);
}
