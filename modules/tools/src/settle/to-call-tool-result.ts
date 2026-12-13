import { mintBlockID } from '@heynixie/wire/text';
import type { CallToolResult } from '@modelcontextprotocol/server';
import invariant from 'tiny-invariant';
import type { ToolImage } from '../types';
import { renderResultText } from './render-result-text';
import type { Settled } from './types';

export function toCallToolResult(settled: Settled): CallToolResult {
  const reply = settled.reply;
  const text = renderResultText(settled, mintBlockID);

  const notices =
    settled.conditionNotice === undefined
      ? []
      : [{ type: 'text' as const, text: settled.conditionNotice }];

  if (reply.kind === 'text') {
    invariant(text !== null, 'a text reply renders as text');

    return { content: [{ type: 'text', text }, ...notices], isError: reply.isError };
  }

  // The Claude Code CLI ends its turn after a result with this key and makes no further model call.
  const endTurn = settled.endsTurn === true ? { _meta: { 'claude/endTurn': true } } : {};
  const isError = reply.isError === true ? { isError: true } : {};

  if (text === null) {
    return { content: notices, structuredContent: reply.result, ...isError, ...endTurn };
  }

  return {
    content: [{ type: 'text', text }, ...reply.images.map(toImageBlock), ...notices],
    ...isError,
    ...endTurn,
  };
}

function toImageBlock(image: ToolImage) {
  return {
    type: 'image' as const,
    data: Buffer.from(image.bytes).toString('base64'),
    mimeType: image.mediaType,
  };
}
