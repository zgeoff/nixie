import { toSettledResult } from '@zgeoff/std';
import type { ToolOutcome, ToolStep, ToolUse } from '../../types.ts';
import type { SurfaceParts, ToolRunOptions } from '../types.ts';
import { runToolUse } from './run-tool-use.ts';

// Runs one tool use, unless its signal has aborted by the time it would act. An action that its key
// already began still gives its result.
export async function runUncutUse(
  parts: SurfaceParts,
  step: ToolStep,
  use: ToolUse,
  options?: ToolRunOptions,
): Promise<ToolOutcome> {
  const heard = { isCut: false };

  const uncut: ToolStep = {
    ...step,
    act: async (key, operation, input) => {
      if (!use.signal.aborted) {
        return step.act(key, operation, input);
      }

      const began = await step.findAction(key, operation);

      heard.isCut = began === null;

      return began ?? { kind: 'stopped', hasBegun: false };
    },
  };

  const settled = await toSettledResult(runToolUse(parts, uncut, use, options));

  // Nothing ran, whether or not nixie could word that.
  if (heard.isCut) {
    return {
      kind: 'interrupted',
      text: 'This call did not run: it was interrupted.',
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  if (settled.status === 'rejected') {
    throw settled.reason;
  }

  return settled.value;
}
