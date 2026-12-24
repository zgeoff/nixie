import type { ReadTx } from '@heynixie/kernel';
import { PROMPT_SUBJECT_TYPE } from '../constants.ts';
import type { InstructionsParts, InstructionsScope } from '../operations/types.ts';
import type { PromptBody } from '../schema/prompt-body-schema.ts';
import type { HeldPrompt } from '../types.ts';
import { pickPromptName } from './pick-prompt-name.ts';

// The persona or an override by its name, opened from the store, so a forget reaches whatever is made
// from it. It opens no other prompt. null for one that was never changed, was forgotten or would not
// open.
export async function readHeldPrompt(
  tx: ReadTx<InstructionsScope>,
  parts: Pick<InstructionsParts, 'listHeld' | 'versions'>,
  prompt: string,
): Promise<HeldPrompt | null> {
  const held = parts.listHeld().find((entry) => pickPromptName(entry.body) === prompt);

  if (held === undefined) {
    return null;
  }

  const read = await parts.versions.read(tx, { type: PROMPT_SUBJECT_TYPE, id: held.itemID });

  return read.kind === 'found'
    ? { itemID: held.itemID, version: read.item.version, body: read.item.body }
    : null;
}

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
