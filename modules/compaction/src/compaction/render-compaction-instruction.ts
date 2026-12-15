import type { PromptOverrides } from '@heynixie/prompts';
import { renderPrompt } from '@heynixie/prompts';
import { renderSystemMessage } from '@heynixie/wire/text';
import { countSummaryWords } from '../utils/count-summary-words';

export interface CompactionInstruction {
  readonly at: string;

  readonly summaryTokens: number;

  // the most tokens of recent exchanges that the next session opens with after the summary
  readonly recentTokens: number;

  readonly ownerName: string;
  readonly prompts: PromptOverrides;
}

export function renderCompactionInstruction(instruction: CompactionInstruction): string {
  return renderSystemMessage({
    type: 'compaction',
    at: instruction.at,
    body: renderPrompt(
      'compaction',
      {
        owner: { name: instruction.ownerName },
        summary: {
          words: countSummaryWords(instruction.summaryTokens),
          recentSentence:
            instruction.recentTokens > 0
              ? ' The newest exchanges of this session follow the summary word for word.'
              : '',
        },
      },
      instruction.prompts,
    ),
  });
}
