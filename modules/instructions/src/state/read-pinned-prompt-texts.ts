import type { ReadTx } from '@heynixie/kernel';
import { PROMPT_SUBJECT_TYPE } from '../constants.ts';
import type { InstructionsParts, InstructionsScope } from '../operations/types.ts';
import type { RenderedThreadPrompt } from '../schema/render/constants.ts';
import type { HeldPrompt, ThreadPromptTexts } from '../types.ts';

export async function readPinnedPromptTexts(
  tx: ReadTx<InstructionsScope>,
  parts: InstructionsParts,
  versions: RenderedThreadPrompt['versions'],
): Promise<ThreadPromptTexts | null> {
  const read = async (prompt: keyof ThreadPromptTexts): Promise<HeldPrompt | null | 'missing'> => {
    const selected = versions.find((one) => one.prompt === prompt);

    if (selected === undefined) {
      return null;
    }

    if (selected.itemID === null) {
      return 'missing';
    }

    const subject = { type: PROMPT_SUBJECT_TYPE, id: selected.itemID };

    const found = await parts.versions.read(tx, subject, selected.version);

    return found.kind === 'found'
      ? { itemID: selected.itemID, version: found.item.version, body: found.item.body }
      : 'missing';
  };

  const [shared, persona, instructions] = await Promise.all([
    read('shared'),
    read('persona'),
    read('instructions'),
  ]);

  return shared === 'missing' || persona === 'missing' || instructions === 'missing'
    ? null
    : { shared, persona, instructions };
}
