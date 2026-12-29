import type { ReadTx } from '@heynixie/kernel';
import { INSTRUCTIONS_NAME, PERSONA_NAME } from '../constants.ts';
import type { InstructionsParts, InstructionsScope } from '../operations/types.ts';
import type { PromptProfile, ThreadPromptTexts } from '../types.ts';
import { buildPromptTarget } from './build-prompt-target.ts';
import { readHeldPrompt } from './read-held-prompt.ts';

export async function readThreadPromptTexts(
  tx: ReadTx<InstructionsScope>,
  parts: InstructionsParts,
  profile: PromptProfile,
): Promise<ThreadPromptTexts> {
  const persona = buildPromptTarget(PERSONA_NAME, profile);
  const instructions = buildPromptTarget(INSTRUCTIONS_NAME, profile);

  const [shared, personaText, instructionsText] = await Promise.all([
    readHeldPrompt(tx, parts, 'shared'),
    readHeldPrompt(tx, parts, persona.prompt, persona.agentID),
    readHeldPrompt(tx, parts, instructions.prompt, instructions.agentID),
  ]);

  return { shared, persona: personaText, instructions: instructionsText };
}
