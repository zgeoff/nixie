import type { ReadTx } from '@heynixie/kernel';
import { PROMPT_SUBJECT_TYPE } from '../constants.ts';
import type { InstructionsParts, InstructionsScope } from '../operations/types.ts';
import type { HeldPrompt } from '../types.ts';
import { pickPromptName } from './pick-prompt-name.ts';

// Opens only the named prompt. Returns null when it is absent, forgotten or unreadable.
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
