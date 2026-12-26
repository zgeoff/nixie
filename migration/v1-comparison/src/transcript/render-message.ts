import { match } from 'ts-pattern';
import type { TranscriptBlock, TranscriptMessage } from '../types.ts';

// Writes one message as text under a heading that names who it is from, and its number in the
// request when it has one.
export function renderMessage(message: TranscriptMessage, number: number | null): string {
  const prefix = number === null ? '' : `${number}. `;

  const heading = match(message)
    .with({ role: 'user' }, () => `#### ${prefix}User`)
    .with({ role: 'assistant' }, () => `#### ${prefix}Assistant`)
    .with({ role: 'result' }, (result) =>
      result.isError
        ? `#### ${prefix}Result of ${result.name}, an error`
        : `#### ${prefix}Result of ${result.name}`,
    )
    .exhaustive();

  return [heading, ...message.blocks.map(renderBlock)].join('\n\n');
}

function renderBlock(block: TranscriptBlock): string {
  return match(block)
    .with({ kind: 'text' }, (text) => text.text)
    .with(
      { kind: 'image' },
      (image) => `[a picture, ${image.mediaType}, ${image.bytes} bytes, sha256 ${image.digest}]`,
    )
    .with({ kind: 'reasoning' }, (reasoning) => `[reasoning]\n${reasoning.text}`)
    .with({ kind: 'call' }, (call) => `[call ${call.name}]\n${JSON.stringify(call.input, null, 2)}`)
    .exhaustive();
}
