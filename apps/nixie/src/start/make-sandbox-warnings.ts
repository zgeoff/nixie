import type { CodeOptions } from '@heynixie/code';
import type { SandboxFailure, SandboxesOptions } from '@heynixie/sandboxes';
import { P, match } from 'ts-pattern';

export interface SandboxWarnings {
  readonly warnSandboxFailure: SandboxesOptions['onFailure'];
  readonly warnCodeFailure: CodeOptions['onFailure'];
}

const LONGEST_LINE_CHARACTERS = 1000;

// Tells the operator why a sandbox or a code run in one failed, in one line each, with every known
// secret cut. The assistant and the pages never show the reason.
export function makeSandboxWarnings(scrubText: (text: string) => string): SandboxWarnings {
  const warn = (text: string): void => {
    // Shortened last, because the scrub finds only a whole secret.
    console.warn(scrubText(`sandbox warning: ${text}`).slice(0, LONGEST_LINE_CHARACTERS));
  };

  return {
    warnSandboxFailure: (failure) => {
      warn(
        `could not ${failure.doing} the ${formatSandbox(failure)}: ${readReason(failure.error)}`,
      );
    },
    warnCodeFailure: (failure) => {
      warn(`a code run broke in the code.run sandbox ${failure.sandboxID}: ${failure.reason}`);
    },
  };
}

function formatSandbox(failure: SandboxFailure): string {
  return match(failure)
    .with({ kind: P.string }, (named) => `${named.kind} sandbox ${named.sandboxID}`)
    .otherwise((unnamed) => `sandbox ${unnamed.sandboxID}`);
}

function readReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
