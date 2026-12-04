import type { NoticeState } from '@heynixie/channels';
import { readOpenHandover } from '@heynixie/connectors/computer';
import type { Log } from '@heynixie/log/records';
import { readSpendStopRow } from '@heynixie/spend';

export interface NoticeSources {
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;

  // the proposals and the unknown outcomes that wait in the digest
  readonly readApprovalCount: () => Promise<number>;

  // the pending vault entries that went past their notice time, or null with no vault
  readonly readUnsettledCount: (() => Promise<number>) | null;

  // whether this nixie tracks spending, and so can stop it
  readonly isSpendOn: boolean;
}

// What waits for the user now: the digest's items, an open ask to take over the computer, the
// pending vault entries that no sign-in settled, and the spending stop.
export async function readNoticeState(sources: NoticeSources): Promise<NoticeState> {
  const approvalCount = await sources.readApprovalCount();
  const handover = await readOpenHandover(sources.log);

  const unsettled = sources.readUnsettledCount === null ? 0 : await sources.readUnsettledCount();
  const stop = sources.isSpendOn ? await readSpendStopRow(sources.log.writer.db) : null;

  return {
    count: approvalCount + unsettled + (handover === null ? 0 : 1),
    isStopStanding: stop !== null,
  };
}
