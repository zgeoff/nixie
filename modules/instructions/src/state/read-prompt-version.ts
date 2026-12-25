import type { ReadTx } from '@heynixie/kernel';
import { PROMPT_SUBJECT_TYPE } from '../constants.ts';
import type { InstructionsParts, InstructionsScope } from '../operations/types.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { HeldPrompt } from '../types.ts';

// The words of one version, or null when it would not open or was never written.
export async function readPromptVersion(
  tx: ReadTx<InstructionsScope>,
  parts: Pick<InstructionsParts, 'versions'>,
  held: HeldPrompt,
  version: number,
): Promise<PromptBody | null> {
  if (version === held.version) {
    return held.body;
  }

  const read = await parts.versions.read(
    tx,
    { type: PROMPT_SUBJECT_TYPE, id: held.itemID },
    version,
  );

  return read.kind === 'found' ? read.item.body : null;
}
