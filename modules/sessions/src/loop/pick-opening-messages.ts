import { renderDeferredToolBlock } from '@heynixie/tools/search';
import type { InputMessage, ToolDeclaration } from '@heynixie/wire/loop';

// The opening's first message ends with the block of the names of its deferred tools. An opening
// with no message gets one that holds the block alone, and one that defers no tool is unchanged.
export function pickOpeningMessages(
  messages: readonly InputMessage[],
  tools: readonly ToolDeclaration[],
): InputMessage[] {
  const block = renderDeferredToolBlock(
    tools.filter((tool) => tool.isDeferred === true).map((tool) => tool.name),
  );

  if (block === null) {
    return [...messages];
  }

  const text = { type: 'text' as const, text: block };
  const [first, ...rest] = messages;

  if (first === undefined) {
    return [{ role: 'user', content: [text] }];
  }

  return [{ ...first, content: [...first.content, text] }, ...rest];
}
