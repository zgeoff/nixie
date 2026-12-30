import type { ReadTx } from '@heynixie/kernel';
import { PROMPT_SUBJECT_TYPE } from '../constants.ts';
import type { InstructionsParts, InstructionsScope } from '../operations/types.ts';
import type { HeldPrompt } from '../types.ts';
import { pickPromptName } from './pick-prompt-name.ts';

// The persona or an override by its name, opened from the store, so activity lists it among what an
// action read. It opens no other prompt. null for one that was never changed, was forgotten or would
// not open.
export async function readHeldPrompt(
  tx: ReadTx<InstructionsScope>,
  parts: Pick<InstructionsParts, 'listHeld' | 'versions'>,
  prompt: string,
  agentID: string | null = null,
): Promise<HeldPrompt | null> {
  const held = parts.listHeld().find((entry) => {
    const body = entry.body;
    const owner = body.kind === 'persona' ? (body.agentID ?? null) : null;

    return pickPromptName(body) === prompt && owner === agentID;
  });

  if (held === undefined) {
    return null;
  }

  const read = await parts.versions.read(tx, { type: PROMPT_SUBJECT_TYPE, id: held.itemID });

  return read.kind === 'found'
    ? { itemID: held.itemID, version: read.item.version, body: read.item.body }
    : null;
}
