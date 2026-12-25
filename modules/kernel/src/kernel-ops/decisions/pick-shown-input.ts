import { match } from 'ts-pattern';
import type { ActionInput } from '../../act/types.ts';
import type { KernelOperations, OutputOf } from '../../types.ts';

type ShownInput = OutputOf<KernelOperations['kernel.result']>['input'];

export interface InputFacts {
  readonly input: ActionInput;

  // whether the action is done, and its operation says of what it returned that it is not private
  readonly isJudgedPublic: boolean;

  // whether the words the action was described with are private; null when it kept none
  readonly isSummaryPrivate: boolean | null;

  // whether the operation can mark an action private, which one that has gone may have done
  readonly mayBePrivate: boolean;

  // whether a line of the action's card is private, or nothing can say that none is
  readonly hasPrivateLine: boolean;
}

// What a reader sees of an action's input until the user opens it, the same whoever asked. An input that is gone holds no
// words, so it reads as forgotten before anything asks whether it was private.
export function pickShownInput(facts: InputFacts): ShownInput {
  if (facts.input.kind === 'erased') {
    return { kind: 'forgotten' };
  }

  if (!isKnownPublic(facts)) {
    return { kind: 'private' };
  }

  return match(facts.input)
    .with({ kind: 'present' }, (input) => ({ kind: 'present' as const, value: input.value }))
    .with({ kind: 'damaged' }, () => ({ kind: 'damaged' as const }))
    .exhaustive();
}

function isKnownPublic(facts: InputFacts): boolean {
  if (facts.isSummaryPrivate === true || facts.hasPrivateLine) {
    return false;
  }

  return !facts.mayBePrivate || facts.isSummaryPrivate === false || facts.isJudgedPublic;
}
