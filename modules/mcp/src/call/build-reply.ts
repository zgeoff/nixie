import type { JsonValue } from '@heynixie/kernel';
import type { z } from 'zod';
import { cutText } from './cut-text.ts';
import { pickPictureType } from './pick-picture-type.ts';
import type { PictureType } from './pick-picture-type.ts';
import { toolResultSchema } from './tool-result-schema.ts';

export interface Picture {
  readonly mediaType: PictureType;
  readonly bytes: Uint8Array;
}

export interface ReplyPlan {
  // Checks the data of a tool that lists an output form, or null for a tool that lists none.
  readonly data: z.ZodType<JsonValue> | null;
  readonly textChars: number;
}

export type ToolReply =
  | {
      readonly kind: 'done';
      readonly text: string;

      // Set only for a tool that lists an output form, as the server sent it.
      readonly data?: JsonValue;
      readonly pictures: readonly Picture[];
    }

  // The tool may have changed something before it failed.
  | { readonly kind: 'refused'; readonly reason: string };

const MAX_PICTURES = 20;

// What a call gives its caller, out of the result that the server sent.
export function buildReply(result: unknown, plan: ReplyPlan): ToolReply {
  const parsed = toolResultSchema.safeParse(result).data;

  if (parsed === undefined) {
    return { kind: 'refused', reason: "the server answered in a form that nixie can't read" };
  }

  if (parsed.resultType !== undefined && parsed.resultType !== 'complete') {
    return {
      kind: 'refused',
      reason: "the server asked for more before it would finish, which nixie can't answer yet",
    };
  }

  const texts = parsed.content.flatMap((block) =>
    block.type === 'text' && block.text !== undefined ? [block.text] : [],
  );

  if (parsed.isError === true) {
    const words = cutText(texts.join('\n\n'), plan.textChars);

    return {
      kind: 'refused',
      reason: `The server answered: ${words === '' ? 'the tool failed' : words}`,
    };
  }

  const pictures = parsed.content
    .flatMap((block) => (block.type === 'image' ? [parsePicture(block.data)] : []))
    .filter((picture) => picture !== null)
    .slice(0, MAX_PICTURES);

  if (plan.data !== null) {
    return parsed.structuredContent !== undefined &&
      plan.data.safeParse(parsed.structuredContent).success
      ? { kind: 'done', text: '', data: parsed.structuredContent, pictures }
      : { kind: 'refused', reason: "the server's data doesn't fit the form that it lists" };
  }

  const leftOut = parsed.content.length - texts.length - pictures.length;

  // A server that answers with data should repeat it as text, so the data counts only alone.
  const body =
    texts.length === 0 && parsed.structuredContent !== undefined
      ? JSON.stringify(parsed.structuredContent)
      : texts.join('\n\n');

  const lines = [
    cutText(body, plan.textChars),
    ...(leftOut === 0 ? [] : [`[nixie left out ${formatParts(leftOut)} of the answer]`]),
  ];

  return { kind: 'done', text: lines.filter((line) => line !== '').join('\n\n'), pictures };
}

function parsePicture(data: string | undefined): Picture | null {
  if (data === undefined) {
    return null;
  }

  // It throws on text that is no base64.
  try {
    const bytes = Uint8Array.fromBase64(data);
    const mediaType = pickPictureType(bytes);

    return mediaType === null ? null : { mediaType, bytes };
  } catch {
    return null;
  }
}

function formatParts(count: number): string {
  return count === 1 ? '1 part' : `${count} parts`;
}
