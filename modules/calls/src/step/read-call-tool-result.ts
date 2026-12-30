import { bindLiveToolResults, makeFenceSource, renderOutsideText } from '@heynixie/agent';
import type { ToolOutcome, ToolSurface } from '@heynixie/agent';
import type { CallsOptions, ToolRequest } from '../types.ts';
import type { CallStep } from './types.ts';

interface ResultSource {
  readonly tools: ToolSurface;
  readonly live: CallsOptions['liveToolResults'];
}

export async function readCallToolResult(
  step: CallStep,
  source: ResultSource,
  request: ToolRequest,
  outcome: ToolOutcome,
): Promise<string> {
  const live = source.live;

  if (live === undefined || outcome.actionID === undefined) {
    return outcome.text;
  }

  const direct = source.tools.findOperationName(request.name);

  for (const [name, operation] of live.binding.operations) {
    if (direct !== null && direct !== operation) {
      continue;
    }

    // Named dispatch has no operation of its own. Look for the action the surface actually ran.
    if (direct === null) {
      const action = await step.findAction(request.id, operation);

      if (action?.kind !== 'done' || action.actionID !== outcome.actionID) {
        continue;
      }
    }

    const read = bindLiveToolResults(
      step,
      live.binding,
      { read: (work) => step.commit((tx) => work(tx.wired)) },
      live.scrubText,
    );

    const current = await read(name, request.id, outcome.actionID);

    if (current === null || current.body === null) {
      return current?.text ?? outcome.text;
    }

    const fence = await step.commit((tx) => Promise.resolve(makeFenceSource(tx.newID)()));

    return `${current.text}\n\n${renderOutsideText(current.body, fence)}`;
  }

  return outcome.text;
}
