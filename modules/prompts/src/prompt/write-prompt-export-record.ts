import type { Definitions, Log } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { promptsOverrideExportedCodec } from '../override/prompts-override-exported-codec';
import type { PromptsTables } from '../types';
import { writePromptApprovalState } from './write-prompt-approval-state';

export interface PromptExport {
  readonly approvalID: string;
  readonly pullRequestURL: string | null;
  readonly definitions: Definitions;
}

export async function writePromptExportRecord(
  tx: Transaction<unknown>,
  log: Log,
  promptExport: PromptExport,
): Promise<void> {
  const approval = await tx
    .$extendTables<PromptsTables>()
    .selectFrom('prompt_approvals')
    .select(['proposal_id', 'thread'])
    .where('approval_id', '=', promptExport.approvalID)
    .executeTakeFirstOrThrow();

  if (promptExport.pullRequestURL === null) {
    await writePromptApprovalState(tx, {
      approvalID: promptExport.approvalID,
      to: 'superseded',
      at: log.writer.clock.now(),
    });

    await writeRecordsInTransaction(tx, log, [
      {
        kind: 'prompts.override_export_failed',
        definitions: promptExport.definitions,
        ...(approval.thread === null ? {} : { thread: approval.thread }),
        payload: { proposalID: approval.proposal_id, approvalID: promptExport.approvalID },
      },
    ]);

    return;
  }

  await writeRecordsInTransaction(tx, log, [
    {
      kind: 'prompts.override_exported',
      definitions: promptExport.definitions,
      ...(approval.thread === null ? {} : { thread: approval.thread }),
      payload: promptsOverrideExportedCodec.encode({
        proposalID: approval.proposal_id,
        approvalID: promptExport.approvalID,
        pullRequestURL: promptExport.pullRequestURL,
      }),
    },
  ]);
}
