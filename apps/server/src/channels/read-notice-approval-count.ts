import type { buildProposalCoreDeps } from '@heynixie/api';
import { readApprovalItems } from '@heynixie/api';
import { countNoticeApprovals } from './count-notice-approvals';

type ApprovalContext = Parameters<typeof readApprovalItems>[0];

type ApprovalDeps = ReturnType<typeof buildProposalCoreDeps>;

type ReadMemory = Parameters<typeof readApprovalItems>[2];

// How many proposals and unknown outcomes wait for the owner, leaving out the deferred ones.
export async function readNoticeApprovalCount(
  context: ApprovalContext,
  deps: ApprovalDeps,
  readMemory: ReadMemory,
): Promise<number> {
  const listed = await readApprovalItems(context, deps, readMemory);

  return countNoticeApprovals(listed);
}
