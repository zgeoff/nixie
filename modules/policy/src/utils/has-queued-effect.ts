import type { Effect } from '../types';

const queuedEffects: ReadonlySet<Effect> = new Set([
  'write',
  'delete',
  'send',
  'spend',
  'sign_in',
  'account_origin',
  'account_create',
  'device',
  'computer_run',
  'install_package',
]);

// The notebook and phone start erasure inside the calling step and finish after it commits.
// Keep that execution order even after approval. The policy still decides a delete in both cases.
export function hasQueuedEffect(effects: readonly Effect[], tool?: string): boolean {
  if (
    effects.length === 1 &&
    effects[0] === 'delete' &&
    (tool === 'notebook.forget' || tool === 'phone.forget')
  ) {
    return false;
  }

  return effects.some((effect) => queuedEffects.has(effect));
}
