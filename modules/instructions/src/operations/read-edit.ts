import type { ReadTx } from '@heynixie/kernel';
import { buildPromptEdit } from '../edit/build-prompt-edit.ts';
import type { PromptEdit } from '../edit/types.ts';
import { readHeldPrompt } from '../state/read-held-prompt.ts';
import { readPromptVersion } from '../state/read-prompt-version.ts';
import type { HeldPrompt } from '../types.ts';
import type { PromptEditDraft } from './to-edit-request.ts';
import type { InstructionsParts, InstructionsScope } from './types.ts';

export interface EditRead {
  readonly held: HeldPrompt | null;
  readonly edit: PromptEdit;
}

// What the edit makes of the prompt as it stands.
export async function readEdit(
  tx: ReadTx<InstructionsScope>,
  parts: InstructionsParts,
  draft: PromptEditDraft,
): Promise<EditRead> {
  const held = await readHeldPrompt(tx, parts, draft.prompt);

  const read =
    held === null || draft.version === null
      ? null
      : await readPromptVersion(tx, parts, held, draft.version);

  const edit = buildPromptEdit(parts.registry, draft, {
    now: held,
    read: draft.version !== null && read === null ? 'unknown' : read,
  });

  return { held, edit };
}
