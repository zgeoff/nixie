import { COMPACTION_PROMPT } from '../../constants.ts';
import { fillOwnerText } from '../../words/render/fill-owner-text.ts';
import { frameSystemMessage } from '../render/frame-system-message.ts';

export interface CompactionInstruction {
  // The feature's own words for the instruction, or null for the loop's.
  readonly body: string | null;
  readonly words: number;
  readonly ownerName: string;
  readonly blockID: string;
  readonly at: string;
}

// The instruction a compaction request ends with, in a compaction element.
export function renderCompactionInstruction(instruction: CompactionInstruction): string {
  return frameSystemMessage({
    type: 'compaction',
    blockID: instruction.blockID,
    at: instruction.at,
    body: instruction.body ?? renderOwnBody(instruction),
  });
}

function renderOwnBody(instruction: CompactionInstruction): string {
  const parts = COMPACTION_PROMPT.parts;

  const text = COMPACTION_PROMPT.template
    .replace('{{ parts.instruction }}', () => parts.instruction)
    .replace('{{ parts.safety }}', () => parts.safety)
    .replaceAll('{{ summary.words }}', String(instruction.words));

  return fillOwnerText(text, instruction.ownerName);
}
