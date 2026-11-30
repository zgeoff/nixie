import type { Log } from '@heynixie/log/records';
import type { PromptProposalAnswerEvent } from '@heynixie/prompts';
import { readPromptProposalAnswers, renderPromptProposalAnswer } from '@heynixie/prompts';
import type { EventKind } from '@heynixie/sessions/events';

// modules/sessions imports modules/prompts, so the event kind that joins them lives here.
export function buildPromptProposalAnswerKind(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  thread: string,
): EventKind<PromptProposalAnswerEvent> {
  return {
    name: 'prompt_proposal_answer',
    read: (range) => readPromptProposalAnswers(log, thread, range),
    render: (detail) => renderPromptProposalAnswer(detail),
  };
}
