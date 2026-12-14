import type { ContractClient } from '@heynixie/contract';

// Approves each pending widget publication or placement, as the owner does on the approvals page. The browser
// that `bun verify` drives holds a device session, which the approvals page refuses, so the harness answers for it.
// Returns how many calls it approved.
export async function approveHeldRegion(client: ContractClient): Promise<number> {
  const listed = await client.approvals.listItems();

  const held = listed.items.filter(
    (item) =>
      item.proposal.kind === 'action' &&
      item.proposal.state === 'pending' &&
      item.body !== null &&
      (item.body.approveLabel.startsWith('Run device.region') ||
        item.body.approveLabel.startsWith('Run widget.publish')),
  );

  for (const item of held) {
    await client.approvals.answerProposal({
      proposalID: item.proposal.proposalID,
      actionHash: item.proposal.actionHash,
      choice: 'approve',
      clientActionID: crypto.randomUUID(),
    });
  }

  if (held.length === 0) {
    throw new Error('no widget publication or placement waits for an answer');
  }

  return held.length;
}
