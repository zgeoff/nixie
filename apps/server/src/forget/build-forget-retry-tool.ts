import type { ErasureStuckPort } from '@heynixie/api';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildStuckForgetsResult } from './build-stuck-forgets-result';
import { erasureNotStartedMessage, stuckForgetsOutput, stuckForgetsResults } from './constants';

export function buildForgetRetryTool(readPort: () => ErasureStuckPort | null): ToolDefinition {
  return {
    name: 'forget.retry',
    description:
      'Runs the cleanup of each stuck forget again, and returns the forgets still open after ' +
      'it, as forget.list_stuck lists them. Use it when forget.list_stuck shows a stuck ' +
      'forget. It erases only what you or {{ owner.name }} already chose to forget, so it ' +
      "needs no one's review. Tell {{ owner.name }} about any forget that stays stuck.",
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: stuckForgetsOutput,
    declaration: {
      effects: ['note'],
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

      const stuck = await port.retryStuck();

      return { status: 'ok', result: buildStuckForgetsResult(stuck) };
    },
  };
}
