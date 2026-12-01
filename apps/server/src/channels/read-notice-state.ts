import type { NoticeState } from '@heynixie/channels';
import { readOpenHandover } from '@heynixie/connectors/computer';
import type { Log } from '@heynixie/log/records';
import { readSpendStopRow } from '@heynixie/spend';

export interface NoticeSources {
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;

  // the proposals and the unknown outcomes that wait in the digest
  readonly readApprovalCount: () => Promise<number>;

  // whether this nixie tracks spending, and so can stop it
  readonly isSpendOn: boolean;
}

// What waits for the user now: the digest's items, an open ask to take over the computer, and the
// spending stop.
export async function readNoticeState(sources: NoticeSources): Promise<NoticeState> {
  const approvalCount = await sources.readApprovalCount();
  const handover = await readOpenHandover(sources.log);

  const stop = sources.isSpendOn ? await readSpendStopRow(sources.log.writer.db) : null;

  return {
    count: approvalCount + (handover === null ? 0 : 1),
    isStopStanding: stop !== null,
  };
}
