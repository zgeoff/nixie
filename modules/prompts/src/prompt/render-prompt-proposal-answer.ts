import invariant from 'tiny-invariant';
import type { PromptProposalAnswerEvent } from '../types';

export function renderPromptProposalAnswer(detail: PromptProposalAnswerEvent): string {
  const proposal = `your prompt override ${detail.proposalID} (${detail.promptID})`;

  if (detail.step === 'export_failed') {
    return `nixie could not export ${proposal} because the repository changed. Read the latest text with prompt.read before trying again.`;
  }

  invariant(detail.pullRequestURL !== null, 'an export record holds its pull request');

  return (
    `nixie opened ${detail.pullRequestURL} with ${proposal}. The override applies after ` +
    'that pull request merges and live is promoted in the definitions repo.'
  );
}
