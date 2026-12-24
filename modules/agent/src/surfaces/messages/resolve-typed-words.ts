import { findMessageType, text } from '@heynixie/threads';
import type { Message, PastedSpan } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { PlacedReader, SurfaceParts } from '../types.ts';
import { wordOrRefuse } from '../word-or-refuse.ts';
import { resolveShownValue } from './resolve-shown-value.ts';
import type { MessageWords } from './types.ts';

// A message as its type words it, with the files it names and the parts that the user pasted.
export async function resolveTypedWords(
  parts: SurfaceParts,
  message: Message,
  reader: PlacedReader,
): Promise<MessageWords> {
  const type = findMessageType(message);

  if (type === null || message.value === null) {
    return { text: 'This came from a feature that nixie no longer has.', messageType: 'message' };
  }

  const formatWords =
    (reader.isForUser === true ? type.formatUserWords : undefined) ?? type.formatWords;

  const shown = await resolveShownValue(parts, type.value, message.value, {
    ...reader,
    names: formatWords === undefined ? 'shown' : 'own',
  });

  return wordOrRefuse(() => {
    const words = type.hasWords === true || text.is(message) ? pickText(shown.value) : null;

    const said =
      formatWords === undefined ? (words ?? JSON.stringify(shown.value)) : formatWords(shown.value);

    // The parts are places in the words as they came, so they fit no other text.
    const pasted = said === pickText(message.value) ? pickPasted(message.value) : [];

    return {
      text: said,
      messageType: type.pickShownAs(message.value),
      ...(pasted.length === 0 ? {} : { pasted }),
      ...(shown.refs.files.length === 0 ? {} : { files: shown.refs.files }),
      ...(shown.refs.pictures.length === 0 ? {} : { pictures: shown.refs.pictures }),
    };
  });
}

function pickText(value: unknown): string | null {
  return isRecord(value) && typeof value['text'] === 'string' ? value['text'] : null;
}

const pastedSpan = z.object({
  start: z.number(),
  end: z.number(),
  source: z.enum(['pasted', 'dropped']),
});

const pastedWords = z.object({ pasted: z.array(pastedSpan) });

function pickPasted(value: unknown): readonly PastedSpan[] {
  const parsed = pastedWords.safeParse(value);

  return parsed.success ? parsed.data.pasted : [];
}
