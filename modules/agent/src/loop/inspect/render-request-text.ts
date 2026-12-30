import type { JsonObject } from '@heynixie/kernel';
import { pick } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { AnswerBlock, ModelMessage, ModelRequest, ToolSpec } from '../../types.ts';
import { MISSING_TEXT } from './constants.ts';

// A reconstructed request as plain text: its system prompt, its tools, then each message in order.
export function renderRequestText(request: ModelRequest, pictureIDs: readonly string[]): string {
  const sections = [
    `=== system ===\n${request.system}`,
    `=== tools ===\n${renderTools(request.tools)}`,
    ...request.messages.map(
      (message, index) => `=== message ${String(index + 1)}: ${renderMessage(message)}`,
    ),
    ...(pictureIDs.length === 0
      ? []
      : [`=== pictures it carried, not included ===\n${pictureIDs.join('\n')}`]),
  ];

  return `${sections.join('\n\n')}\n`;
}

function renderTools(tools: readonly ToolSpec[]): string {
  return JSON.stringify(
    tools.map((tool) => pick(tool, ['name', 'description', 'inputSchema'])),
    null,
    2,
  );
}

function renderMessage(message: ModelMessage): string {
  return match(message)
    .with({ role: 'user' }, (user) => `user ===\n${user.text}`)
    .with({ role: 'assistant' }, (answer) =>
      ['assistant ===', ...answer.content.map((block) => renderBlock(block))].join('\n'),
    )
    .with({ role: 'result' }, (result) => {
      const failed = result.isError ? ', an error' : '';

      const loads =
        result.loads === undefined ? [] : [`[tools loaded here]\n${renderTools(result.loads)}`];

      const lead = `result of ${result.name} (${result.toolUseID}${failed}) ===`;

      return [lead, result.text, ...loads].join('\n');
    })
    .exhaustive();
}

// A signature is the provider's own opaque data, so it stays out.
function renderBlock(block: AnswerBlock): string {
  return match(block)
    .with({ type: 'text' }, (text) => text.text)
    .with({ type: 'reasoning' }, (reasoning) =>
      reasoning.isRedacted === true
        ? '[reasoning redacted by the provider]'
        : `[reasoning]\n${reasoning.text}`,
    )
    .with(
      { type: 'tool-use' },
      (use) => `[tool use ${use.name} (${use.id})]\n${renderInput(use.input)}`,
    )
    .exhaustive();
}

// An input that nixie can no longer read stands as one key with no value, and shows as no JSON, so it
// can't pass for what the model sent.
function renderInput(input: JsonObject): string {
  const isMissing = Object.keys(input).length === 1 && input[MISSING_TEXT] === null;

  return isMissing ? MISSING_TEXT : JSON.stringify(input, null, 2);
}
