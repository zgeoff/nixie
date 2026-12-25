import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import type { RuleBody } from '../types.ts';

export interface GrantedRule {
  // added: the card wrote the rule. excepted: it added the last except blocks to a rule of the user's.
  readonly change: 'added' | 'excepted';
  readonly blocks: number;

  // The task, when a trim found another block of the card that you had changed.
  readonly leftFor?: SubjectRef | null;

  // the rule as the card left it, and as it stands now; null for one that can't be read
  readonly granted: RuleBody | null;
  readonly current: RuleBody | null;

  // whether nothing changed the rule since the card
  readonly isUnchanged: boolean;

  // Whether the task has ended, so that nothing acts for it any more.
  readonly isTaskOver: boolean;
}

// gone: nothing of the card is in the rule any more. leave: something of it is, and stays. An edit can
// leave some of it too: a block of the card that you changed since.
export type TakenBack =
  | { readonly kind: 'retire' }
  | { readonly kind: 'edit'; readonly body: RuleBody; readonly leavesSome: boolean }
  | { readonly kind: 'gone' }
  | { readonly kind: 'leave' };

// What the end of a task, or an undo of its card, takes back of one rule: only what the card added, and
// nothing of an added rule that changed since. The blocks stay in a rule that you made an allow until
// the task is over, because the allow would then cover the task's actions.
export function pickTakenBack(rule: GrantedRule): TakenBack {
  if (rule.change === 'added') {
    return { kind: rule.isUnchanged ? 'retire' : 'leave' };
  }

  const current = rule.current;
  const granted = rule.granted?.except ?? [];
  const added = granted.slice(Math.max(0, granted.length - rule.blocks));

  if (current === null) {
    return { kind: 'leave' };
  }

  const isLeft = hasBlockFor(current.except ?? [], rule.leftFor ?? null);

  if (added.length === 0) {
    return { kind: (rule.leftFor ?? null) !== null && !isLeft ? 'gone' : 'leave' };
  }

  const except = current.except ?? [];
  const kept = collectOthers(except, added);

  // the blocks for the task that stood there before the card have nothing to do with it
  const own = granted.slice(0, granted.length - added.length);

  const leavesSome =
    hasBlockFor(kept, rule.leftFor ?? null) ||
    hasChangedBlock(collectOthers(kept, own), collectOthers(added, except));

  if (kept.length === except.length) {
    return { kind: leavesSome ? 'leave' : 'gone' };
  }

  if (current.ruling === 'allow' && !rule.isTaskOver) {
    return { kind: 'leave' };
  }

  const { except: _except, ...body } = current;

  return {
    kind: 'edit',
    body: kept.length === 0 ? body : { ...body, except: kept },
    leavesSome,
  };
}

type ExceptBlocks = NonNullable<RuleBody['except']>;

function hasBlockFor(except: ExceptBlocks, task: SubjectRef | null): boolean {
  return (
    task !== null &&
    except
      .flatMap((block) => block.subjects ?? [])
      .some((subject) => subject.type === task.type && subject.id === task.id)
  );
}

// The blocks without one of each that the card added.
function collectOthers(except: ExceptBlocks, added: ExceptBlocks): ExceptBlocks {
  return added.reduce((others, block) => {
    const index = others.findIndex((other) => isDeepStrictEqual(other, block));

    return index === -1 ? others : others.toSpliced(index, 1);
  }, except);
}

// Whether a block that the card added is missing, and another for the same task stands in the rule.
function hasChangedBlock(others: ExceptBlocks, missing: ExceptBlocks): boolean {
  const subjects = missing.flatMap((block) => block.subjects ?? []);

  return others
    .flatMap((other) => other.subjects ?? [])
    .some((subject) => subjects.some((one) => isDeepStrictEqual(one, subject)));
}
