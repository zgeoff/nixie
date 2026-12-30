import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { PERSONA_NAME } from '../constants.ts';
import { isAgentPrompt } from '../prompt/is-agent-prompt.ts';
import { buildPromptTarget } from '../state/build-prompt-target.ts';
import type { PromptTarget } from '../types.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

interface TargetInput {
  readonly prompt: string;
  readonly agentID?: string;
}

export async function readPromptTarget(
  tx: ReadTx<InstructionsScope>,
  parts: InstructionsParts,
  input: TargetInput,
  caller: ActionOrigin | null,
): Promise<PromptTarget | null> {
  if (!isAgentPrompt(input.prompt)) {
    return input.agentID === undefined ? buildPromptTarget(input.prompt, null) : null;
  }

  if (parts.threads === undefined) {
    return input.agentID === undefined && input.prompt === PERSONA_NAME
      ? buildPromptTarget(input.prompt, null)
      : null;
  }

  if (caller === null && input.agentID === undefined) {
    return null;
  }

  const profile = await parts.threads.readProfile(tx.wired, caller, input.agentID ?? null);

  return profile === null ? null : buildPromptTarget(input.prompt, profile);
}
