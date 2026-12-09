import type { TakeBackCause } from './write-task-rules-take-back';

export interface TaskRulesFacts {
  readonly kind: 'define' | 'undefine' | 'repo_version';

  // the authority hash of the version in force before the change, null when none is
  readonly before: string | null;

  // the authority hash of the version the change puts in force, null when it puts none
  readonly after: string | null;
}

export interface TaskRulesMove {
  // takes the job's rules back and withdraws its open card when not null
  readonly takeBack: TakeBackCause | null;
  readonly isProposing: boolean;
}

// A change that keeps the authority, such as a new schedule, keeps the job's rules. Any other
// change takes them back first, so a job never runs under a yes given for another version, and a
// create under a reused ID takes back an older block that names the ID.
export function pickTaskRulesMove(facts: TaskRulesFacts): TaskRulesMove {
  if (facts.kind === 'undefine') {
    return { takeBack: 'undefine', isProposing: false };
  }

  if (facts.before !== null && facts.before === facts.after) {
    return { takeBack: null, isProposing: false };
  }

  if (facts.kind === 'repo_version') {
    return { takeBack: 'repo_version', isProposing: false };
  }

  return { takeBack: facts.before === null ? 'reused_id' : 'authority_changed', isProposing: true };
}
