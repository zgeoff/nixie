import { resumeRefusals, taskRaiseHooks } from '@heynixie/api';
import type { SpendContext } from '@heynixie/spend';
import { makeRaisedLimitHook, readSpendResumeRefusal, spendHoldSource } from '@heynixie/spend';
import { holdSources } from '@heynixie/tasks/task';

// Fills the lists that the spending stop adds to: the Resume refusal, the follow-up of a raise to
// the sandbox's limit, and the hold on a task. All three stay empty when the config sets no
// spendStop.
export function fillSpendLists(spend: SpendContext | null): void {
  const refusals = spend === null ? [] : [() => readSpendResumeRefusal(spend)];
  const hooks = spend === null ? [] : [makeRaisedLimitHook(spend)];

  resumeRefusals.set(refusals);
  taskRaiseHooks.set(hooks);

  const holds = spend === null ? [] : [spendHoldSource];

  holdSources.set(holds);
}
