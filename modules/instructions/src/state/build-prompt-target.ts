import { INSTRUCTIONS_NAME } from '../constants.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { PromptProfile, PromptTarget } from '../types.ts';

export function buildPromptTarget(prompt: string, profile: PromptProfile | null): PromptTarget {
  const isInstructions = prompt === INSTRUCTIONS_NAME;

  const agentID =
    profile === null || (!isInstructions && profile.usesLegacyPersona) ? null : profile.agentID;

  const fallback: PromptBody | null =
    profile === null
      ? null
      : {
          kind: 'persona',
          text: (isInstructions ? profile.instructions : profile.persona) ?? '',
          reason: null,
        };

  return { prompt, agentID, profile, fallback };
}
