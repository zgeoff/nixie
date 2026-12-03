import type { ErasureStuckPort } from '@heynixie/api';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildStuckForgetsResult } from './build-stuck-forgets-result';
import { erasureNotStartedMessage, stuckForgetsOutput, stuckForgetsResults } from './constants';

// Declares read, so the starter rule that allows reads lets it through in the conversation.
export function buildForgetStuckTool(readPort: () => ErasureStuckPort | null): ToolDefinition {
  return {
    name: 'forget.list_stuck',
    description:
      'Lists each forget that has stayed open too long, 5 minutes unless the config sets ' +
      'another time, with its kind, its ID and how many minutes it has been open. A stuck ' +
      'forget has hidden what it erases, but a step of its cleanup keeps failing, so some of ' +
      'the data may remain. Use it when {{ owner.name }} asks whether a forget finished, or ' +
      'after a forget you asked for. To run the stuck forgets again, use forget.retry, and ' +
      'tell {{ owner.name }} about any that stay stuck.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: stuckForgetsOutput,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: stuckForgetsResults,
    },
    execution: 'direct',
    run: async () => {
      const port = readPort();

      if (port === null) {
        return { status: 'error', message: erasureNotStartedMessage };
      }

      const stuck = await port.readStuck();

      return { status: 'ok', result: buildStuckForgetsResult(stuck) };
    },
  };
}
