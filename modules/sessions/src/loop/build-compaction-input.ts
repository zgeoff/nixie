import type { AnswerMessage, InputBlock, InputMessage, ModelInput } from '@heynixie/wire/loop';
import { renderFenced } from '@heynixie/wire/text';
import { match } from 'ts-pattern';

export interface CompactionInputPlan {
  readonly trigger: 'threshold' | 'overflow';

  // the compaction instruction, which follows the transcript
  readonly instruction: string;

  readonly mint: () => string;
}

// The transcript's system prompt, no tools, and one user message: each message of the transcript as
// text inside a block, as it was sent, then the instruction.
export function buildCompactionInput(input: ModelInput, plan: CompactionInputPlan): ModelInput {
  const newest = input.messages.findLastIndex((message) => message.role === 'assistant');

  const blocks = input.messages.map((message, index) => {
    const isCut = plan.trigger === 'overflow' && message.role === 'result' && index > newest;
    const text = renderMessageText(message);

    return renderFenced({
      tag: 'transcript-message',
      attributes: { role: message.role },
      text: isCut ? cutText(text) : text,
      fence: plan.mint(),
    });
  });

  return {
    cacheKey: input.cacheKey,
    system: input.system,
    tools: [],
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: blocks.join('\n\n') },
          { type: 'text', text: plan.instruction },
        ],
      },
    ],
  };
}

function renderMessageText(message: InputMessage | AnswerMessage): string {
  if (message.role === 'assistant') {
    return message.content
      .flatMap((block) =>
        match(block)
          .with({ type: 'text' }, (text) => [text.text])
          .with({ type: 'call' }, (call) => [
            `Called ${call.name} with ${JSON.stringify(call.input)}`,
          ])
          .with({ type: 'reasoning' }, () => [])
          .exhaustive(),
      )
      .join('\n');
  }

  return message.content.map((block) => renderInputBlock(block)).join('\n');
}

const imageLine = '[An image was here. The summary input holds no image.]';

function renderInputBlock(block: InputBlock): string {
  return match(block)
    .with({ type: 'text' }, (text) => text.text)
    .with({ type: 'image' }, () => imageLine)
    .exhaustive();
}

// After an overflow, each result of the newest assistant message keeps this many characters, so the
// results that filled the window fit in the summary's input.
const overflowResultChars = 2000;

function cutText(text: string): string {
  return text.length <= overflowResultChars
    ? text
    : `${text.slice(0, overflowResultChars)}\n[The rest of this result is cut.]`;
}
