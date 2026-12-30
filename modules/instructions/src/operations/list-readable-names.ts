import { INSTRUCTIONS_NAME, PERSONA_NAME } from '../constants.ts';
import { listPromptNames } from '../prompt/list-prompt-names.ts';
import { pickPromptName } from '../state/pick-prompt-name.ts';
import type { InstructionsParts } from './types.ts';

// The persona, each prompt here, and each that you changed and this nixie doesn't have.
export function listReadableNames(
  parts: Pick<InstructionsParts, 'registry' | 'listHeld' | 'threads'>,
): readonly string[] {
  return [
    ...new Set([
      PERSONA_NAME,
      ...(parts.threads === undefined ? [] : [INSTRUCTIONS_NAME]),
      ...listPromptNames(parts.registry).filter(
        (prompt) => parts.threads !== undefined || prompt !== 'shared',
      ),
      ...parts.listHeld().map((held) => pickPromptName(held.body)),
    ]),
  ];
}
