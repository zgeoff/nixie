import type { Step } from '@heynixie/threads';
import type { LoopRuntime } from '../turn/types.ts';
import type { HookTransactions, LiveToolResults } from '../types.ts';

export function bindLiveToolResults(
  step: Pick<Step, 'origin' | 'stopped' | 'findAction'>,
  live: LiveToolResults,
  transactions: Pick<HookTransactions, 'read'>,
  scrubText: (text: string) => string,
): NonNullable<LoopRuntime['liveToolResults']>['read'] {
  return async (toolName, toolUseKey, actionID) => {
    const operation =
      live.operations.get(toolName) ?? (live.inputs?.has(toolName) === true ? toolName : undefined);

    if (operation === undefined) {
      return null;
    }

    const unavailable = {
      text: 'You cannot open this tool result.',
      isError: true,
      body: null,
    };

    const asker = step.origin;

    if (step.stopped.aborted || !asker.mayUse(operation)) {
      return unavailable;
    }

    const result = await step.findAction(toolUseKey, operation);

    if (result?.kind !== 'done' || result.actionID !== actionID || step.stopped.aborted) {
      return unavailable;
    }

    const opened = await live.read(operation, result.value, asker, transactions);

    return step.stopped.aborted
      ? unavailable
      : {
          ...opened,
          text: scrubText(opened.text),
          body: opened.body === null ? null : scrubText(opened.body),
        };
  };
}
