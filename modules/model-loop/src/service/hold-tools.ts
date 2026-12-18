import type { ToolHolder } from '@heynixie/agent';
import type { Scope } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';

// What a surface needs of a thread, acting under the use's own key: after a crash the key returns
// what the first try became.
export function holdTools<S extends Scope>(step: Step<S>, useKey: string): ToolHolder {
  return {
    capability: {
      list: step.capability.list,
      onlyUses: step.capability.onlyUses,
      actUnchecked: (operation, input) => step.act(useKey, operation, input),
    },
  };
}
