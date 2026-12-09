import { createHash } from 'node:crypto';
import type { InputBlock, InputMessage } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import type { ToolImage } from '../types';
import { renderResultText } from './render-result-text';
import type { Settled } from './types';

type ResultMessage = Extract<InputMessage, { role: 'result' }>;

export interface RenderedResult {
  readonly message: ResultMessage;

  // the bytes of each image the message names, in the order of its image blocks
  readonly images: readonly Uint8Array<ArrayBuffer>[];

  // the model's loop ends its turn after this result
  readonly endsTurn: boolean;
}

// The result as the loop harness's model reads it: the text the older harnesses' model reads, or
// the result's JSON where they send it as structured content, then its images. The room fields
// that the older harnesses' image caps add stay out, because no image cap applies here.
export function toResultMessage(settled: Settled, place: number): RenderedResult {
  const shown = withoutRoomFields(settled);
  const reply = shown.reply;
  const images = reply.kind === 'typed' ? reply.images : [];
  const rendered = renderResultText(shown);
  const text = rendered ?? (reply.kind === 'typed' ? JSON.stringify(reply.result) : null);

  invariant(text !== null, 'only a typed result reaches the older harnesses as structured content');

  const content: InputBlock[] = [
    { type: 'text', text },
    ...images.map((image) => toImageBlock(image)),
  ];

  return {
    message: {
      role: 'result',
      call: place,
      isError: reply.kind === 'text' ? reply.isError : reply.isError === true,
      content,
    },
    images: images.map((image) => new Uint8Array(image.bytes)),
    endsTurn: settled.endsTurn === true,
  };
}

const roomFields = new Set(['isShown', 'roomLeft']);

function withoutRoomFields(settled: Settled): Settled {
  const reply = settled.reply;

  if (reply.kind === 'text') {
    return settled;
  }

  const result = Object.fromEntries(
    Object.entries(reply.result).filter(([key]) => !roomFields.has(key)),
  );

  return { ...settled, reply: { ...reply, result } };
}

function toImageBlock(image: ToolImage): InputBlock {
  return {
    type: 'image',
    mediaType: image.mediaType,
    sha256: createHash('sha256').update(image.bytes).digest('hex'),
  };
}
