import type { CodeOptions } from '@heynixie/code';
import type { Log } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import type { SandboxesOptions } from '@heynixie/sandboxes';

export interface SandboxLog {
  readonly logSandboxFailure: SandboxesOptions['onFailure'];
  readonly logCodeFailure: CodeOptions['onFailure'];
}

// Tells the person who runs nixie which sandbox failed at what, or which step of a code run broke,
// in one line each. The assistant and the pages never show it.
export function makeSandboxLog(log: Log): SandboxLog {
  return {
    logSandboxFailure: (failure) => {
      const { error, ...known } = failure;

      log('sandboxes.sandbox_failed', { ...known, ...toErrorFields(error) }, 'warn');
    },
    logCodeFailure: (failure) => {
      log('code.run_broke', { ...failure }, 'warn');
    },
  };
}
