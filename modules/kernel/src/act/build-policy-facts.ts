import type { InstalledOperation } from '../kernel-parts.ts';
import type { AnsweredAction, JudgedImpact, PolicyFacts } from '../types.ts';
import { pickEffects } from './pick-effects.ts';
import type { ActionAsker } from './types.ts';

export interface JudgedFacts {
  readonly installed: InstalledOperation;
  readonly asker: Pick<ActionAsker, 'actor' | 'cause'>;
  readonly value: unknown;
  readonly inputDigest: string;
  readonly impact: JudgedImpact;

  // The action whose impact it is, or null when nothing is borrowed.
  readonly answers: AnsweredAction | null;
  readonly atMs: number;
}

// What the policy judges of an action, beside who answers for it.
export function buildPolicyFacts(judged: JudgedFacts): PolicyFacts {
  const installed = judged.installed;

  // A borrowed impact says what the other action does, not what this one does.
  const borrowsImpact = installed.kernelImpact !== null;

  return {
    actor: judged.asker.actor,
    operation: installed.name,
    input: judged.value,
    inputDigest: judged.inputDigest,
    contentArgs: installed.operation.content ?? null,
    impact: judged.impact,
    effects: borrowsImpact ? installed.effects : pickEffects(installed, judged.impact),
    cause: judged.asker.cause,
    atMs: judged.atMs,
    ...(judged.answers === null ? {} : { answers: judged.answers }),
  };
}
