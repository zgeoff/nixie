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

      // How many parts of the answer it holds nothing of.
      readonly leftOut: number;

      // Neither the words nor the data say anything. It may still hold pictures or parts left out.
      readonly isBlank: boolean;
    }

  // The server said no, and may have changed something before it did.
  | { readonly kind: 'refused'; readonly reason: string }

  // The tool may have done its work, and nixie can't use what it answered. The fault follows the name of
  // the tool, and holds no word of the server.
  | { readonly kind: 'broken'; readonly fault: string };

// What a call gives its caller, out of the result that the server sent.
export function buildReply(result: unknown, plan: ReplyPlan): ToolReply {
  const parsed = toolResultSchema.safeParse(result).data;

  if (parsed === undefined) {
    return { kind: 'broken', fault: "answered in a form that nixie can't read" };
  }

  if (parsed.resultType !== undefined && parsed.resultType !== 'complete') {
    return {
      kind: 'refused',
      reason: "the server asked for more before it would finish, which nixie can't answer yet",
    };
  }

  const texts = parsed.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));

  if (parsed.isError === true) {
    const words = cutText(texts.join('\n\n'), plan.textChars);

    return {
      kind: 'refused',
      reason: `The server answered: ${words === '' ? 'the tool failed' : words}`,
    };
  }

  const pictures = parsed.content
    .flatMap((block) => (block.type === 'image' ? [parsePicture(block.data)] : []))
    .filter((picture) => picture !== null);

  const data = parsed.structuredContent;
  const leftOut = parsed.content.length - texts.length - pictures.length;

  if (plan.data !== null && data !== undefined && plan.data.safeParse(data).success) {
    return { kind: 'done', text: '', data, pictures, leftOut, isBlank: isBlankData(data) };
  }

  const text = texts.join('\n\n');
  const hasWords = text.trim() !== '';
  const lone = (plan.data === null ? texts.length === 0 : !hasWords) ? data : undefined;
  const isBlank = lone === undefined ? !hasWords : isBlankData(lone);
  const body = lone === undefined ? text : JSON.stringify(lone);

  if (plan.data !== null && isBlank && pictures.length === 0) {
    return {
      kind: 'broken',
      fault: leftOut === 0 ? 'answered with nothing' : "answered in a form that nixie can't read",
    };
  }

  return {
    kind: 'done',
    text: cutText(body, plan.textChars),
    pictures,
    leftOut,
    isBlank,
  };
}

function parsePicture(data: string): Picture | null {
  // It throws on text that is no base64.
  try {
    const bytes = Uint8Array.fromBase64(data);
    const mediaType = pickPictureType(bytes);

    return mediaType === null ? null : { mediaType, bytes };
  } catch {
    return null;
  }
}

function isBlankData(data: JsonValue): boolean {
  return typeof data === 'object' && data !== null
    ? Object.values(data).every((value) => isBlankValue(value))
    : isBlankValue(data);
}

function isBlankValue(value: JsonValue): boolean {
  if (typeof value === 'string') {
    return value.trim() === '';
  }

  return value === null || (typeof value === 'object' && Object.keys(value).length === 0);
}
