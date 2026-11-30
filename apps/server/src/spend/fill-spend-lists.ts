import { resumeRefusals, taskRaiseHooks } from '@heynixie/api';
import type { SpendContext } from '@heynixie/spend';
import { makeRaisedLimitHook, readSpendResumeRefusal } from '@heynixie/spend';

// Fills the lists that the API follows a Resume and a raise with: the refusal while the spending
// stop stands, and the follow-up of a raise to the sandbox's limit. It empties both when the config
// sets no spendStop, and runs before the API takes a request.
export function fillSpendLists(spend: SpendContext | null): void {
  const refusals = spend === null ? [] : [() => readSpendResumeRefusal(spend)];
  const hooks = spend === null ? [] : [makeRaisedLimitHook(spend)];

  resumeRefusals.set(refusals);
  taskRaiseHooks.set(hooks);
}
