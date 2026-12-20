import type { SandboxRow } from '../types.ts';

export interface CleanUpFacts {
  readonly rows: readonly SandboxRow[];
  readonly live: ReadonlySet<string>;

  // Whether nobody opened a persistent sandbox for long enough. It decides only for one that
  // doesn't matter.
  readonly isUnused: (row: SandboxRow) => boolean;
}

export interface CleanUpPlan {
  readonly remove: readonly string[];

  // Persistent ones that nobody has open, which a crash may have left awake.
  readonly idle: readonly string[];
}

// Works only from the service's own notes, never from what the runtime lists, so it can't touch
// another installation's. One given up goes even while somebody has it open.
export function collectCleanUp(facts: CleanUpFacts): CleanUpPlan {
  const rows = facts.rows.filter((row) => row.state === 'leaving' || !facts.live.has(row.id));
  const isDone = (row: SandboxRow) => !isPersistent(row) || (!row.matters && facts.isUnused(row));

  return {
    remove: rows.filter((row) => isDone(row)).map((row) => row.id),
    idle: rows.filter((row) => !isDone(row)).map((row) => row.id),
  };
}

function isPersistent(row: SandboxRow): boolean {
  return row.state === 'ready' && row.key !== null;
}
