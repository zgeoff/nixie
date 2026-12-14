import { createHash } from 'node:crypto';
import type { ImageMediaType, InputBlock, InputMessage } from '@heynixie/wire/loop';
import { imageMediaTypes } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import type { ToolImage } from '../types';
import { isOutsideSources } from './is-outside-sources';
import { renderOutsideResult } from './render-outside-result';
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

export function toResultMessage(
  settled: Settled,
  place: number,
  mint: () => string,
): RenderedResult {
  const shown = withUntrustedTextFenced(settled);
  const reply = shown.reply;
  const images = reply.kind === 'typed' ? reply.images.flatMap((image) => toSentImage(image)) : [];

  // A skill's trusted name and hash share a result with untrusted instructions and file names.
  const rendered =
    reply.kind === 'typed' && settled.skillsShown !== undefined
      ? renderOutsideResult(reply.result, mint)
      : renderResultText(shown, mint);

  const text = rendered ?? (reply.kind === 'typed' ? JSON.stringify(reply.result) : null);

  invariant(text !== null, 'only a typed result reaches the older harnesses as structured content');

  const content: InputBlock[] = [
    { type: 'text', text },
    ...images.map((image) => toImageBlock(image)),
  ];

  if (settled.conditionNotice !== undefined) {
    content.push({ type: 'text', text: settled.conditionNotice });
  }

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

// A text reply whose every source is untrusted, such as a tool error that quotes an outside
// service, reaches the model inside the fence, as outside text does.
function withUntrustedTextFenced(settled: Settled): Settled {
  const reply = settled.reply;

  if (reply.kind !== 'text' || !isOutsideSources(settled.sources)) {
    return settled;
  }

  return { ...settled, reply: { ...reply, isOutside: true as const } };
}

interface SentImage {
  readonly mediaType: ImageMediaType;
  readonly bytes: Uint8Array;
}

// A tool names its image's type, and a model input carries only the types every model API reads,
// so an image of any other type stays out, as the inbox leaves out an approved call's.
function toSentImage(image: ToolImage): readonly SentImage[] {
  const mediaType = imageMediaTypes.find((type) => type === image.mediaType);

  return mediaType === undefined ? [] : [{ mediaType, bytes: image.bytes }];
}

function toImageBlock(image: SentImage): InputBlock {
  return {
    type: 'image',
    mediaType: image.mediaType,
    sha256: createHash('sha256').update(image.bytes).digest('hex'),
    bytes: image.bytes.length,
  };
}
